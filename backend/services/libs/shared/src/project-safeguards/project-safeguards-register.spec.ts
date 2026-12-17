import { ForbiddenException, HttpException } from "@nestjs/common";

import { ProjectSafeguardsService } from "./project-safeguards.service";
import { ProjectSafeguardsQueryService } from "./project-safeguards-query.service";
import { RiskProfileReviewQueueService } from "../risk-profile-template/risk-profile-review-queue.service";
import { RiskProfileItemService } from "../risk-profile-template/risk-profile-item.service";
import { RiskProfileTemplateService } from "../risk-profile-template/risk-profile-template.service";

import { RiskProfileTemplate } from "../entities/risk.profile.template.entity";
import { RiskProfileTemplateVersion } from "../entities/risk.profile.template.version.entity";
import { RiskProfileActivity } from "../entities/risk.profile.activity.entity";
import { RiskProfileRisk } from "../entities/risk.profile.risk.entity";
import { RiskProfileMeasure } from "../entities/risk.profile.measure.entity";
import { RiskProfileIndicator } from "../entities/risk.profile.indicator.entity";
import { RiskProfileReviewQueueEntry } from "../entities/risk.profile.review.queue.entry.entity";

import { ProjectSesRecord } from "../entities/project.ses.record.entity";
import { ProjectEntity } from "../entities/projects.entity";

import { OverallRiskCategory } from "../enum/overall.risk.category.enum";
import { CompanyRole } from "../enum/company.role.enum";
import { Role } from "../casl/role.enum";

import {
  db,
  ledger,
  resetDb,
  helperService,
} from "../risk-profile-template/risk-profile-fake-db";
import {
  context,
  icAdmin,
  MONITORING_DOC,
  pdAdmin,
  PROJECT_REF,
  registerPayload,
  registerRepoStub,
} from "./project-safeguards-fake-db";

// Safeguards step 3: the Risk Register's reads.
//
// WHAT IS AND IS NOT COVERED HERE. listVersions and getRecordById go through find/findOne, so
// the harness answers them exactly as Postgres would and they are tested on their results. The
// feed does not: it reads a view the harness has no equivalent of, with ILIKE, IN and = ANY.
// Imitating that in memory would only assert that the fake agrees with itself, so the feed is
// tested on the QUERY IT BUILDS - which scope a certifier gets, that the category filter
// coalesces, that an unlisted sort key is refused - and on its results end to end, in
// tests/e2e/article6/safeguards-register.spec.ts.

let service: ProjectSafeguardsService;
let registerRepo: any;
let queryService: ProjectSafeguardsQueryService;

// A real DNA user. Spelled from the enum rather than as a literal: "Government" is not a
// value CompanyRole has, so a hand-written one would exercise the "neither PD nor IC" branch
// while claiming to cover the registry.
const dnaUser: any = {
  id: 1,
  companyId: 1,
  companyRole: CompanyRole.DESIGNATED_NATIONAL_AUTHORITY,
  role: Role.Admin,
};

// A role with no Read(ProjectSesRecord) grant at all. Ministry is the one that matters: it
// mirrors the DNA across most of the registry and is deliberately left out of this feature.
const ministryUser: any = {
  id: 2,
  companyId: 3,
  companyRole: CompanyRole.MINISTRY,
  role: Role.Admin,
};

beforeEach(() => {
  resetDb();
  const templateService = new RiskProfileTemplateService(
    db.repo(RiskProfileTemplate),
    db.repo(RiskProfileTemplateVersion),
    db.repo(null),
    helperService,
    ledger as any
  );
  const itemService = new RiskProfileItemService(
    db.repo(RiskProfileActivity),
    db.repo(RiskProfileRisk),
    db.repo(RiskProfileMeasure),
    db.repo(RiskProfileIndicator),
    templateService,
    helperService
  );
  const reviewQueue = new RiskProfileReviewQueueService(
    db.repo(RiskProfileReviewQueueEntry),
    templateService,
    itemService,
    helperService
  );
  service = new ProjectSafeguardsService(db.repo(ProjectSesRecord), reviewQueue);
  registerRepo = registerRepoStub([{ projectRefId: PROJECT_REF }], 1);
  queryService = new ProjectSafeguardsQueryService(
    db.repo(ProjectSesRecord),
    registerRepo,
    helperService
  );
});

// One register per cycle, with a correction inside cycle 1 so the version ladder under test is
// V1.0 (superseded), V1.1, V2.0 - the shape the dropdown has to render.
const submit = (activityVersion: number, sourceDocumentVersion: number) =>
  service.projectFromMonitoringReport(
    registerPayload(),
    context({ activityVersion, sourceDocumentVersion }),
    pdAdmin,
    db.manager
  );

const seedLadder = async () => {
  await submit(1, 1);
  await submit(1, 2);
  await submit(2, 1);
};

const seedProject = (certifiers: number[] = []) =>
  db.manager.save(ProjectEntity, {
    refId: PROJECT_REF,
    title: "Cookstoves Vanuatu",
    companyId: pdAdmin.companyId,
    independentCertifiers: certifiers,
  });

describe("listVersions", () => {
  it("lists every revision of every cycle, newest first", async () => {
    await seedLadder();

    const response = await queryService.listVersions(PROJECT_REF, dnaUser);
    const labels = response.data.map((version: any) => version.versionLabel);

    expect(labels).toEqual(["V2.0", "V1.1", "V1.0"]);
    expect(response.total).toBe(3);
  });

  it("keeps the superseded revision, which is the only record of what was first submitted", async () => {
    await seedLadder();

    const response = await queryService.listVersions(PROJECT_REF, dnaUser);
    const first = response.data.find((version: any) => version.versionLabel === "V1.0");

    expect(first).toBeDefined();
    expect(first.isLatest).toBe(false);
  });

  it("returns an empty list for a project that has never filed a register", async () => {
    const response = await queryService.listVersions("PRJ-NONE", dnaUser);

    expect(response.data).toEqual([]);
    expect(response.total).toBe(0);
  });

  it("refuses a developer from another company", async () => {
    await submit(1, 1);

    await expect(
      queryService.listVersions(PROJECT_REF, { ...pdAdmin, companyId: 999 })
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("refuses a certifier the project is not assigned to, and allows one it is", async () => {
    await submit(1, 1);
    await seedProject([]);

    await expect(queryService.listVersions(PROJECT_REF, icAdmin)).rejects.toBeInstanceOf(
      ForbiddenException
    );

    await db.manager.update(
      ProjectEntity,
      { refId: PROJECT_REF },
      { independentCertifiers: [icAdmin.companyId] }
    );

    await expect(queryService.listVersions(PROJECT_REF, icAdmin)).resolves.toBeDefined();
  });
});

describe("getRecordById", () => {
  it("expands a superseded revision, which no other read can reach", async () => {
    await seedLadder();

    const versions = await queryService.listVersions(PROJECT_REF, dnaUser);
    const superseded = versions.data.find((v: any) => v.versionLabel === "V1.0");

    const response = await queryService.getRecordById(superseded.recordId, dnaUser);

    expect(response.data.versionLabel).toBe("V1.0");
    expect(response.data.risks).toHaveLength(2);
    expect(response.data.risks[0].measures).toHaveLength(1);
    expect(response.data.risks[0].indicators[0].evidence).toHaveLength(1);
  });

  it("404s an unknown record rather than returning null", async () => {
    await expect(
      queryService.getRecordById("00000000-0000-0000-0000-000000000000", dnaUser)
    ).rejects.toBeInstanceOf(HttpException);
  });

  it("refuses a developer from another company", async () => {
    const record: any = await submit(1, 1);

    await expect(
      queryService.getRecordById(record.recordId, { ...pdAdmin, companyId: 999 })
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("queryRegister", () => {
  const query = (overrides: any = {}) =>
    queryService.queryRegister(
      { page: 1, size: 10, ...overrides } as any,
      undefined,
      dnaUser
    );

  it("pages and orders by submission time by default", async () => {
    await query({ page: 2, size: 5 });

    expect(registerRepo.recorded.offset).toBe(5);
    expect(registerRepo.recorded.limit).toBe(5);
    expect(registerRepo.recorded.order.dir).toBe("DESC");
    expect(registerRepo.recorded.order.col).toContain("submittedTime");
  });

  it("falls back to the screened category when filtering, as the column does", async () => {
    await query({ categories: [OverallRiskCategory.HIGH] });

    const fragment = registerRepo.recorded.where.find((w: string) => w.includes("IN (:..."));
    expect(fragment).toContain("COALESCE");
    expect(fragment).toContain("derivedRiskCategory");
    expect(fragment).toContain("overallRiskCategory");
    expect(registerRepo.recorded.params.categories).toEqual([OverallRiskCategory.HIGH]);
  });

  it("escapes LIKE wildcards in the search text", async () => {
    await query({ search: "100% complete" });

    expect(registerRepo.recorded.params.search).toBe("%100\\% complete%");
  });

  it("scopes a certifier to the projects it is assigned to", async () => {
    await queryService.queryRegister({ page: 1, size: 10 } as any, undefined, icAdmin);

    const fragment = registerRepo.recorded.where.find((w: string) => w.includes("ANY("));
    expect(fragment).toContain("independentCertifiers");
    expect(registerRepo.recorded.params.certifierCompanyId).toBe(icAdmin.companyId);
  });

  it("adds no assignment condition for the DNA, which sees the whole portfolio", async () => {
    await query();

    expect(registerRepo.recorded.where.some((w: string) => w.includes("ANY("))).toBe(false);
  });

  it("refuses a sort key that is not on the whitelist", async () => {
    await expect(query({ sort: { key: "companyId; DROP TABLE", order: "ASC" } })).rejects.toBeInstanceOf(
      HttpException
    );
  });
});

// ----------------------------------------------------------------- who may read at all
//
// The routes pass onlyInject to PoliciesGuardEx, which refuses nobody - it only injects the
// CASL condition. A role with no Read(ProjectSesRecord) grant therefore produces no condition,
// and a feed that reads an absent condition as "no filter" would hand that role every project
// in the country. These are the tests for the check that stands in the guard's place.

describe("read access by company role", () => {
  const feed = (user: any) =>
    queryService.queryRegister({ page: 1, size: 10 } as any, undefined, user);

  it("lets the DNA, a developer and a certifier in", async () => {
    await submit(1, 1);
    await seedProject([icAdmin.companyId]);

    await expect(feed(dnaUser)).resolves.toBeDefined();
    await expect(feed(pdAdmin)).resolves.toBeDefined();
    await expect(feed(icAdmin)).resolves.toBeDefined();
  });

  it("refuses a Ministry user the feed", async () => {
    await expect(feed(ministryUser)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("refuses a Ministry user one project's versions and one version's detail", async () => {
    const record: any = await submit(1, 1);

    await expect(
      queryService.listVersions(PROJECT_REF, ministryUser)
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      queryService.getRecordById(record.recordId, ministryUser)
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("refuses a Ministry user the step-2 reads too, including where there is no record", async () => {
    await submit(1, 1);

    await expect(
      queryService.getRecord(MONITORING_DOC, ministryUser)
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Deliberately asserted on a project with nothing to find: answering 200-with-null would
    // tell a role that may not read registers whether this one has any.
    await expect(
      queryService.getLatestForUser("PRJ-NONE", undefined, ministryUser)
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("still serves an internal caller that passes no user", async () => {
    // The write path and the plain lookups take an EntityManager and no actor; a role check
    // that refused them would break the report steppers rather than any attacker.
    await submit(1, 1);

    await expect(
      queryService.getRecordByDocument(MONITORING_DOC, db.manager)
    ).resolves.toBeTruthy();
  });
});
