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
import { ProjectSesRisk } from "../entities/project.ses.risk.entity";

import { SesRecordStatus } from "../enum/project.ses.enum";
import { DocumentStatus } from "../enum/document.status";

import {
  db,
  ledger,
  resetDb,
  helperService,
} from "../risk-profile-template/risk-profile-fake-db";
import { registerRepoStub } from "./project-safeguards-fake-db";
import {
  context,
  MONITORING_DOC,
  pdAdmin,
  PROJECT_REF,
  registerPayload,
} from "./project-safeguards-fake-db";

// The V{cycle}.{revision} ladder, as its own suite, because this is where the subtle bugs will
// be: every number is read off a structure the document layer already maintains, and getting one
// of them from the wrong place produces a register that looks right and charts wrong.
//
// The ladder under test, which is the one the document layer actually enforces:
//   1st monitoring report      -> new activity (version 1), document v1  -> V1.0
//   IC rejects                 -> activity KEPT, document IC_REJECTED    -> V1.0 Returned
//   PD corrects and resubmits  -> same activity, document v2             -> V1.1, supersedes V1.0
//   IC approves                -> MONITORING_REPORT_VERIFIED             -> V1.x Accepted
//   next monitoring cycle      -> new activity (version 2), document v1  -> V2.0

let service: ProjectSafeguardsService;
let queryService: ProjectSafeguardsQueryService;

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
  queryService = new ProjectSafeguardsQueryService(
    db.repo(ProjectSesRecord),
    // The register feed's view. Unused by these specs - the list page's own spec stubs it with
    // a builder that records what it was asked for, which is the only part of a view the
    // in-memory harness can say anything about.
    registerRepoStub(),
    helperService
  );
});

// One submission. activityVersion is the monitoring cycle; documentVersion and documentRefId are
// what addDocument would have assigned.
const submit = (opts: {
  cycle: number;
  documentVersion: number;
  documentRefId?: number;
}) =>
  service.projectFromMonitoringReport(
    registerPayload(),
    context({
      activityVersion: opts.cycle,
      activityId: 300 + opts.cycle,
      sourceDocumentRefId: opts.documentRefId ?? MONITORING_DOC + opts.documentVersion,
      sourceDocumentVersion: opts.documentVersion,
    }),
    pdAdmin,
    db.manager
  );

const records = () =>
  [...db.rows(ProjectSesRecord)].sort((a, b) =>
    a.cycleNumber === b.cycleNumber
      ? a.revisionNumber - b.revisionNumber
      : a.cycleNumber - b.cycleNumber
  );

const labels = () => records().map((r) => r.versionLabel);

// ----------------------------------------------------------------- the ladder

describe("the version ladder", () => {
  it("labels the first monitoring report V1.0", async () => {
    await submit({ cycle: 1, documentVersion: 1 });

    const record = records()[0];
    expect(record.versionLabel).toBe("V1.0");
    expect(record.cycleNumber).toBe(1);
    expect(record.revisionNumber).toBe(0);
    expect(record.isLatest).toBe(true);
    expect(record.supersedesRecordId).toBeUndefined();
  });

  it("labels a correction after rejection V1.1 and supersedes V1.0", async () => {
    const first = await submit({ cycle: 1, documentVersion: 1 });
    await queryService.syncRecordStatus(
      first.sourceDocumentRefId,
      DocumentStatus.IC_REJECTED,
      "certifier",
      db.manager
    );

    await submit({ cycle: 1, documentVersion: 2 });

    const [v10, v11] = records();
    expect(labels()).toEqual(["V1.0", "V1.1"]);
    expect(v11.supersedesRecordId).toBe(v10.recordId);
    expect(v10.isLatest).toBe(false);
    expect(v10.status).toBe(SesRecordStatus.SUPERSEDED);
    expect(v11.isLatest).toBe(true);
  });

  it("keeps climbing the minor for a second correction", async () => {
    await submit({ cycle: 1, documentVersion: 1 });
    await submit({ cycle: 1, documentVersion: 2 });
    await submit({ cycle: 1, documentVersion: 3 });

    expect(labels()).toEqual(["V1.0", "V1.1", "V1.2"]);
  });

  it("starts the next monitoring cycle at V2.0 with no predecessor", async () => {
    await submit({ cycle: 1, documentVersion: 1 });
    await submit({ cycle: 2, documentVersion: 1, documentRefId: 6001 });

    const [, v20] = records();
    expect(labels()).toEqual(["V1.0", "V2.0"]);
    expect(v20.revisionNumber).toBe(0);
    // Null across cycles, because a new cycle replaces nothing - it reports a new period.
    expect(v20.supersedesRecordId).toBeUndefined();
  });

  it("supersedes only within a cycle, leaving the previous cycle's record live", async () => {
    await submit({ cycle: 1, documentVersion: 1 });
    await submit({ cycle: 2, documentVersion: 1, documentRefId: 6001 });
    await submit({ cycle: 2, documentVersion: 2, documentRefId: 6002 });

    const byLabel = Object.fromEntries(records().map((r) => [r.versionLabel, r]));
    expect(byLabel["V1.0"].isLatest).toBe(true);
    expect(byLabel["V2.0"].isLatest).toBe(false);
    expect(byLabel["V2.1"].isLatest).toBe(true);
  });

  it("keeps exactly one live revision per cycle at every step", async () => {
    await submit({ cycle: 1, documentVersion: 1 });
    await submit({ cycle: 1, documentVersion: 2 });
    await submit({ cycle: 2, documentVersion: 1, documentRefId: 6001 });
    await submit({ cycle: 2, documentVersion: 2, documentRefId: 6002 });
    await submit({ cycle: 2, documentVersion: 3, documentRefId: 6003 });

    for (const cycle of [1, 2]) {
      const live = db
        .rows(ProjectSesRecord)
        .filter((r) => r.cycleNumber === cycle && r.isLatest);
      expect(live).toHaveLength(1);
    }
  });
});

// ----------------------------------------------------------------- the defect it is immune to

describe("immunity to skipped document versions", () => {
  it("numbers a correction V1.1 even when the document version has skipped", async () => {
    // The real reason the minor is NOT DocumentEntity.version - 1. addDocument's monitoring
    // resubmission branch finds the previous document without filtering by type, while a
    // verification report is filed under the SAME activityId with a project-global version. So a
    // verification report at version 3 pushes the next monitoring resubmission to 4 rather than
    // 2, and the register would read V1.3 for the first correction.
    await submit({ cycle: 1, documentVersion: 1 });
    await submit({ cycle: 1, documentVersion: 4, documentRefId: 6004 });

    expect(labels()).toEqual(["V1.0", "V1.1"]);
    // The document's own version is still recorded, so the two stay traceable to each other.
    expect(records()[1].sourceDocumentVersion).toBe(4);
  });
});

// ----------------------------------------------------------------- legacy numbering

describe("a project already past cycle 1", () => {
  it("numbers its first register V3.0 rather than V1.0", async () => {
    // Safeguards genuinely were not collected for cycles 1-2, and the label has to keep meaning
    // "monitoring cycle 3" rather than "the third safeguards record".
    await submit({ cycle: 3, documentVersion: 1 });

    const record = records()[0];
    expect(record.versionLabel).toBe("V3.0");
    expect(record.cycleNumber).toBe(3);
  });

  it("leaves the missing cycles absent rather than inventing them", async () => {
    await submit({ cycle: 3, documentVersion: 1 });

    expect(db.rows(ProjectSesRecord)).toHaveLength(1);
    expect(records().map((r) => r.cycleNumber)).toEqual([3]);
  });

  it("corrects within cycle 3 as V3.1", async () => {
    await submit({ cycle: 3, documentVersion: 1 });
    await submit({ cycle: 3, documentVersion: 2 });

    expect(labels()).toEqual(["V3.0", "V3.1"]);
  });
});

// ----------------------------------------------------------------- status sync

describe("syncRecordStatus", () => {
  it("marks a rejected report's register Returned", async () => {
    const record = await submit({ cycle: 1, documentVersion: 1 });

    await queryService.syncRecordStatus(
      record.sourceDocumentRefId,
      DocumentStatus.IC_REJECTED,
      "certifier",
      db.manager
    );

    expect(records()[0].status).toBe(SesRecordStatus.RETURNED);
  });

  it("leaves a returned record current until a correction supersedes it", async () => {
    // Clearing isLatest on a rejection would leave the cycle with no current record at all.
    const record = await submit({ cycle: 1, documentVersion: 1 });

    await queryService.syncRecordStatus(
      record.sourceDocumentRefId,
      DocumentStatus.IC_REJECTED,
      "certifier",
      db.manager
    );

    expect(records()[0].isLatest).toBe(true);
  });

  it("marks an approved report's register Accepted", async () => {
    const record = await submit({ cycle: 1, documentVersion: 1 });

    await queryService.syncRecordStatus(
      record.sourceDocumentRefId,
      DocumentStatus.IC_APPROVED,
      "certifier",
      db.manager
    );

    expect(records()[0].status).toBe(SesRecordStatus.ACCEPTED);
  });

  it("does not touch a superseded revision", async () => {
    const first = await submit({ cycle: 1, documentVersion: 1 });
    await submit({ cycle: 1, documentVersion: 2 });

    await queryService.syncRecordStatus(
      first.sourceDocumentRefId,
      DocumentStatus.IC_APPROVED,
      "certifier",
      db.manager
    );

    // The superseded revision keeps the status it had when it was replaced.
    expect(records()[0].status).toBe(SesRecordStatus.SUPERSEDED);
  });

  it("ignores an action that is neither an approval nor a rejection", async () => {
    const record = await submit({ cycle: 1, documentVersion: 1 });

    await queryService.syncRecordStatus(
      record.sourceDocumentRefId,
      DocumentStatus.PENDING,
      "certifier",
      db.manager
    );

    expect(records()[0].status).toBe(SesRecordStatus.SUBMITTED);
  });
});

// ----------------------------------------------------------------- reads

describe("getLatestRecord", () => {
  it("returns the newest revision of the newest cycle", async () => {
    await submit({ cycle: 1, documentVersion: 1 });
    await submit({ cycle: 2, documentVersion: 1, documentRefId: 6001 });
    await submit({ cycle: 2, documentVersion: 2, documentRefId: 6002 });

    const latest = await queryService.getLatestRecord(PROJECT_REF, undefined, db.manager);

    expect(latest.versionLabel).toBe("V2.1");
  });

  it("returns the live revision of one named cycle", async () => {
    await submit({ cycle: 1, documentVersion: 1 });
    await submit({ cycle: 2, documentVersion: 1, documentRefId: 6001 });

    const cycleOne = await queryService.getLatestRecord(PROJECT_REF, 1, db.manager);

    expect(cycleOne.versionLabel).toBe("V1.0");
  });

  it("returns null for a cycle the project has no record for", async () => {
    // A legacy project's missing cycles, which readers must tolerate rather than assume.
    await submit({ cycle: 3, documentVersion: 1 });

    expect(await queryService.getLatestRecord(PROJECT_REF, 1, db.manager)).toBeNull();
  });
});
