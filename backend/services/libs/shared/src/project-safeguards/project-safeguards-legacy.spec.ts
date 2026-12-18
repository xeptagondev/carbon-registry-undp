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
import { ProjectSesIndicator } from "../entities/project.ses.indicator.entity";
import { ProjectSesAssessment } from "../entities/project.ses.assessment.entity";

import { AssessmentRating, AssessmentScope } from "../enum/project.ses.enum";
import { RiskSignificance } from "../enum/risk.significance.enum";
import { OverallRiskCategory } from "../enum/overall.risk.category.enum";
import { CompanyRole } from "../enum/company.role.enum";
import { Role } from "../casl/role.enum";

import {
  db,
  ledger,
  resetDb,
  helperService,
  row,
} from "../risk-profile-template/risk-profile-fake-db";
import { registerRepoStub } from "./project-safeguards-fake-db";
import {
  context,
  icAdmin,
  MONITORING_DOC,
  pdAdmin,
  registerPayload,
  VERIFICATION_DOC,
} from "./project-safeguards-fake-db";

// The certifier's side, and the legacy cases that come with shipping onto a live registry.
//
// The case that matters most is the first one below. Neither stepper passes onChange to its
// <Steps>, so navigation is strictly next/prev: a safeguards step a certifier cannot satisfy is a
// verification report they can never submit at all. Every monitoring report already awaiting
// verification on the day this ships hits exactly that, so applyVerification has to be a silent
// no-op rather than a 404 or a throw.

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

const submitRegister = () =>
  service.projectFromMonitoringReport(registerPayload(), context(), pdAdmin, db.manager);

const verificationContext = (version = 1) =>
  context({
    companyId: icAdmin.companyId,
    sourceDocumentRefId: VERIFICATION_DOC,
    sourceDocumentVersion: version,
  });

const verify = (payload: any, version = 1) =>
  service.applyVerification(
    payload,
    verificationContext(version),
    MONITORING_DOC,
    icAdmin,
    db.manager
  );

// ----------------------------------------------------------------- the blocker

describe("verifying a monitoring report that has no register", () => {
  it("writes nothing and does not throw", async () => {
    // No submitRegister() - this is a report filed before the feature existed.
    const written = await verify({
      remarks: "Safeguards reviewed.",
      indicatorRatings: [{ indicatorId: "whatever", rating: AssessmentRating.PASS }],
    });

    expect(written).toBe(0);
    expect(db.rows(ProjectSesAssessment)).toHaveLength(0);
  });

  it("writes nothing when the verification report names no monitoring report", async () => {
    await submitRegister();

    const written = await service.applyVerification(
      { remarks: "Reviewed." },
      verificationContext(),
      undefined,
      icAdmin,
      db.manager
    );

    expect(written).toBe(0);
    expect(db.rows(ProjectSesAssessment)).toHaveLength(0);
  });

  it("reads back as null rather than failing, so the step can render a notice", async () => {
    expect(
      await queryService.getRecordByDocument(MONITORING_DOC, db.manager)
    ).toBeNull();
  });
});

// ----------------------------------------------------------------- verdicts

describe("applyVerification", () => {
  it("records the remarks as a record-scope row with no rating", async () => {
    await submitRegister();

    await verify({ remarks: "Access agreements lag the target." });

    const remarks = db.rows(ProjectSesAssessment);
    expect(remarks).toHaveLength(1);
    expect(remarks[0].scope).toBe(AssessmentScope.RECORD);
    expect(remarks[0].targetId).toBeNull();
    expect(remarks[0].rating).toBeUndefined();
    expect(remarks[0].comment).toBe("Access agreements lag the target.");
  });

  it("records one rating per indicator against the record reviewed", async () => {
    const record = await submitRegister();
    const indicators = db.rows(ProjectSesIndicator);

    await verify({
      indicatorRatings: [
        { indicatorId: indicators[0].indicatorId, rating: AssessmentRating.NEEDS_WORK },
        { indicatorId: indicators[1].indicatorId, rating: AssessmentRating.PASS },
      ],
    });

    const rows = db.rows(ProjectSesAssessment);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.scope === AssessmentScope.INDICATOR)).toBe(true);
    // The link that makes a verdict legible as "rated against V1.0".
    expect(rows.every((r) => r.recordId === record.recordId)).toBe(true);
  });

  it("leaves the developer's own rating untouched", async () => {
    // Different author, different report. A column on the indicator row could not hold both.
    await submitRegister();
    const indicator = db.rows(ProjectSesIndicator)[0];

    await verify({
      indicatorRatings: [
        { indicatorId: indicator.indicatorId, rating: AssessmentRating.FAIL },
      ],
    });

    expect(db.rows(ProjectSesIndicator)[0].selfRating).toBe(AssessmentRating.NEEDS_WORK);
  });

  it("refuses to rate an indicator belonging to another record", async () => {
    // Without this a hand-rolled call could put this certifier's Fail on another project's
    // register.
    await submitRegister();

    const written = await verify({
      indicatorRatings: [
        { indicatorId: "someone-elses-indicator", rating: AssessmentRating.FAIL },
      ],
    });

    expect(written).toBe(0);
    expect(db.rows(ProjectSesAssessment)).toHaveLength(0);
  });

  it("skips an entry carrying neither a rating nor a comment", async () => {
    await submitRegister();
    const indicator = db.rows(ProjectSesIndicator)[0];

    const written = await verify({
      indicatorRatings: [{ indicatorId: indicator.indicatorId }],
    });

    expect(written).toBe(0);
  });

  it("rejects a rating that names no indicator", async () => {
    // Silently dropping it would tell the certifier their verdict was recorded when it was not.
    await submitRegister();

    await expect(
      verify({ indicatorRatings: [{ rating: AssessmentRating.PASS }] })
    ).rejects.toThrow();
  });

  it("is idempotent when the same verification version is re-submitted", async () => {
    await submitRegister();
    const indicator = db.rows(ProjectSesIndicator)[0];

    await verify({
      remarks: "First pass.",
      indicatorRatings: [
        { indicatorId: indicator.indicatorId, rating: AssessmentRating.NEEDS_WORK },
      ],
    });
    await verify({
      remarks: "Corrected wording.",
      indicatorRatings: [
        { indicatorId: indicator.indicatorId, rating: AssessmentRating.PASS },
      ],
    });

    const rows = db.rows(ProjectSesAssessment);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.scope === AssessmentScope.RECORD).comment).toBe(
      "Corrected wording."
    );
    expect(rows.find((r) => r.scope === AssessmentScope.INDICATOR).rating).toBe(
      AssessmentRating.PASS
    );
  });

  it("keeps the earlier version's verdicts when a new version is filed", async () => {
    // The reason the verdict is a row rather than a column: a re-submitted verification report
    // must not erase what version 1 concluded.
    await submitRegister();
    const indicator = db.rows(ProjectSesIndicator)[0];

    await verify(
      {
        indicatorRatings: [
          { indicatorId: indicator.indicatorId, rating: AssessmentRating.FAIL },
        ],
      },
      1
    );
    await verify(
      {
        indicatorRatings: [
          { indicatorId: indicator.indicatorId, rating: AssessmentRating.PASS },
        ],
      },
      2
    );

    const rows = db.rows(ProjectSesAssessment);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.sourceDocumentVersion).sort()).toEqual([1, 2]);
    expect(rows.find((r) => r.sourceDocumentVersion === 1).rating).toBe(
      AssessmentRating.FAIL
    );
  });

  it("writes nothing for a verification report with no safeguards step", async () => {
    await submitRegister();

    expect(await verify(undefined)).toBe(0);
    expect(db.rows(ProjectSesAssessment)).toHaveLength(0);
  });
});

// ----------------------------------------------------------------- reading it back

describe("getRecordByDocument", () => {
  it("nests measures and indicators under their risk", async () => {
    await submitRegister();

    const record = await queryService.getRecordByDocument(MONITORING_DOC, db.manager);

    expect(record.risks).toHaveLength(2);
    expect(record.risks[0].measures).toHaveLength(1);
    expect(record.risks[0].indicators).toHaveLength(1);
    expect(record.risks[1].measures).toHaveLength(1);
  });

  it("attaches evidence to the row it belongs to", async () => {
    await submitRegister();

    const record = await queryService.getRecordByDocument(MONITORING_DOC, db.manager);

    expect(record.risks[0].indicators[0].evidence).toHaveLength(1);
    expect(record.risks[0].indicators[0].evidence[0].title).toBe(
      "Access agreements register Q4"
    );
    expect(record.screeningDocument).not.toBeNull();
  });

  // The read path is the cached column, never the assessment table: the register gets the
  // current verdict with the row it judges, while the table keeps every version's verdict for
  // anything auditing what each verification report actually said.
  it("surfaces the latest verification's verdict and keeps the earlier one out of the read", async () => {
    await submitRegister();
    const indicator = db.rows(ProjectSesIndicator)[0];

    await verify(
      {
        indicatorRatings: [
          { indicatorId: indicator.indicatorId, rating: AssessmentRating.FAIL },
        ],
      },
      1
    );
    await verify(
      {
        indicatorRatings: [
          { indicatorId: indicator.indicatorId, rating: AssessmentRating.PASS },
        ],
      },
      2
    );

    const record = await queryService.getRecordByDocument(MONITORING_DOC, db.manager);
    const read = record.risks[0].indicators[0];

    // Current verdict, straight off the row.
    expect(read.vvbRating).toBe(AssessmentRating.PASS);
    expect(read.verifiedBy).toBeDefined();

    // No version to resolve and no array to index: the read carries one verdict, not a history.
    expect(read.assessments).toBeUndefined();

    // The history is still there to be audited - both versions, newest last written.
    const history = db
      .rows(ProjectSesAssessment)
      .filter((a) => a.targetId === indicator.indicatorId);
    expect(history).toHaveLength(2);
    expect(history.map((a) => a.sourceDocumentVersion).sort()).toEqual([1, 2]);
    expect(
      history.find((a) => a.sourceDocumentVersion === 1)?.rating
    ).toBe(AssessmentRating.FAIL);
    expect(
      history.find((a) => a.sourceDocumentVersion === 2)?.rating
    ).toBe(AssessmentRating.PASS);
  });

  // The same contract for the record-level Remarks box.
  it("caches the remarks onto the record and keeps every version in the log", async () => {
    await submitRegister();

    await verify({ remarks: "First pass, tenure evidence thin" }, 1);
    await verify({ remarks: "Resolved after further mapping" }, 2);

    const record = await queryService.getRecordByDocument(MONITORING_DOC, db.manager);

    expect(record.remarks).toBe("Resolved after further mapping");
    expect(record.remarksBy).toBeDefined();

    const history = db
      .rows(ProjectSesAssessment)
      .filter((a) => a.scope === AssessmentScope.RECORD);
    expect(history).toHaveLength(2);
    expect(
      history.find((a) => a.sourceDocumentVersion === 1)?.comment
    ).toBe("First pass, tenure evidence thin");
  });
});

// ----------------------------------------------------------------- company scope

// The single-record reads enforce the developer-sees-own-company rule themselves, because the
// CASL condition that expresses it cannot be checked by the guard on a GET - see
// assertCompanyScope and the ProjectSesRecord block in casl-ability.factory. These are the tests
// that keep that scope from being lost if the endpoint or the guard flags are ever reshuffled.
describe("company scope", () => {
  const otherDeveloper = {
    id: 13,
    name: "rival developer admin",
    companyId: 99,
    companyRole: CompanyRole.PROJECT_DEVELOPER,
    role: Role.Admin,
  };

  it("gives a developer its own company's register", async () => {
    await submitRegister();

    const response = await queryService.getRecord(MONITORING_DOC, pdAdmin);

    expect(response.data.companyId).toBe(pdAdmin.companyId);
    expect(response.data.risks).toHaveLength(2);
  });

  it("refuses a developer another company's register", async () => {
    await submitRegister();

    await expect(
      queryService.getRecord(MONITORING_DOC, otherDeveloper)
    ).rejects.toThrow();
  });

  it("gives a certifier a register from the company it reviews", async () => {
    await submitRegister();

    const response = await queryService.getRecord(MONITORING_DOC, icAdmin);

    expect(response.data.companyId).toBe(pdAdmin.companyId);
    expect(icAdmin.companyId).not.toBe(pdAdmin.companyId);
  });

  it("matches a developer whose companyId arrives as a bigint string", async () => {
    // Postgres hands bigint columns back as strings while the JWT carries a number. The
    // in-memory harness stores whatever it was given, so this forces the mismatch the real
    // driver produces - without it a strict comparison looks correct here and refuses every
    // developer in production.
    await submitRegister();

    row(ProjectSesRecord, { sourceDocumentRefId: MONITORING_DOC }).companyId = String(
      pdAdmin.companyId
    );

    const response = await queryService.getRecord(MONITORING_DOC, pdAdmin);

    expect(response.data).not.toBeNull();
    expect(response.data.risks).toHaveLength(2);
  });

  it("returns an empty body rather than a refusal when there is no register", async () => {
    // The legacy path: a report filed before safeguards existed. It has to stay readable by
    // anyone who can open the report, or the certifier cannot get past the step at all.
    const response = await queryService.getRecord(MONITORING_DOC, otherDeveloper);

    expect(response.data).toBeNull();
  });
});

// ----------------------------------------------------------------- per-risk review

// The client ER's ProjectRisk.validatorReview. Stored as a Risk-scoped assessment rather than
// columns on the risk row, for the same reason the indicator verdicts are: a re-submitted
// verification report has to add its conclusion without erasing the previous one's.
describe("risk review", () => {
  it("records the certifier's verdict against the risk", async () => {
    await submitRegister();
    const risk = db.rows(ProjectSesRisk)[0];

    const written = await verify({
      riskReviews: [
        {
          riskId: risk.riskId,
          significance: RiskSignificance.SUBSTANTIAL,
          comment: "Tenure unclear.",
        },
      ],
    });

    expect(written).toBe(1);
    const rows = db.rows(ProjectSesAssessment);
    expect(rows).toHaveLength(1);
    expect(rows[0].scope).toBe(AssessmentScope.RISK);
    expect(rows[0].targetId).toBe(risk.riskId);
    expect(rows[0].significance).toBe(RiskSignificance.SUBSTANTIAL);
    expect(rows[0].comment).toBe("Tenure unclear.");
  });

  it("stamps by and at from the certifier and the clock, not the payload", async () => {
    // The two fields the form does not ask for. Accepting them from the client would let a
    // verdict be filed under another name or backdated.
    await submitRegister();
    const risk = db.rows(ProjectSesRisk)[0];
    const before = Date.now();

    await verify({
      riskReviews: [
        {
          riskId: risk.riskId,
          significance: RiskSignificance.HIGH,
          assessedBy: "someone else",
          assessedTime: 1,
        } as any,
      ],
    });

    const row = db.rows(ProjectSesAssessment)[0];
    expect(row.assessedBy).toContain(icAdmin.name);
    expect(row.assessedBy).not.toContain("someone else");
    expect(row.assessedByCompanyId).toBe(icAdmin.companyId);
    expect(row.assessedTime).toBeGreaterThanOrEqual(before);
  });

  it("refuses a verdict aimed at a risk outside this record", async () => {
    await submitRegister();

    const written = await verify({
      riskReviews: [
        {
          riskId: "11111111-2222-3333-4444-555555555555",
          significance: RiskSignificance.HIGH,
        },
      ],
    });

    expect(written).toBe(0);
    expect(db.rows(ProjectSesAssessment)).toHaveLength(0);
  });

  it("rejects a verdict that names no risk", async () => {
    await submitRegister();

    await expect(
      verify({ riskReviews: [{ significance: RiskSignificance.HIGH }] })
    ).rejects.toThrow();
  });

  it("keeps the earlier version's risk verdict when a new version is filed", async () => {
    await submitRegister();
    const risk = db.rows(ProjectSesRisk)[0];

    await verify(
      { riskReviews: [{ riskId: risk.riskId, significance: RiskSignificance.HIGH }] },
      1
    );
    await verify(
      { riskReviews: [{ riskId: risk.riskId, significance: RiskSignificance.LOW }] },
      2
    );

    const rows = db
      .rows(ProjectSesAssessment)
      .filter((r: any) => r.scope === AssessmentScope.RISK);
    expect(rows).toHaveLength(2);
    expect(rows.find((r: any) => r.sourceDocumentVersion === 1).significance).toBe(
      RiskSignificance.HIGH
    );
    expect(rows.find((r: any) => r.sourceDocumentVersion === 2).significance).toBe(
      RiskSignificance.LOW
    );
  });
});

// ----------------------------------------------------------------- risk review cache

// project_ses_risk carries a cache of the certifier's newest verdict, so a plain select on the
// risk row shows it without joining project_ses_assessment. The assessment table stays the full
// history; this is just a read shortcut for it.
describe("risk review cache", () => {
  it("writes the verdict onto the risk row, not only the assessment table", async () => {
    await submitRegister();
    const risk = db.rows(ProjectSesRisk)[0];

    await verify({
      riskReviews: [
        { riskId: risk.riskId, significance: RiskSignificance.SUBSTANTIAL, comment: "Needs a survey." },
      ],
    });

    const updated = db.rows(ProjectSesRisk).find((r: any) => r.riskId === risk.riskId);
    expect(updated.validatorSignificance).toBe(RiskSignificance.SUBSTANTIAL);
    expect(updated.validatorComment).toBe("Needs a survey.");
    expect(updated.validatedBy).toContain(icAdmin.name);
    expect(updated.validatedTime).toBeGreaterThan(0);
  });

  it("overwrites the cache with the newest verification, keeping the full history in the assessment table", async () => {
    await submitRegister();
    const risk = db.rows(ProjectSesRisk)[0];

    await verify({ riskReviews: [{ riskId: risk.riskId, significance: RiskSignificance.HIGH }] }, 1);
    await verify({ riskReviews: [{ riskId: risk.riskId, significance: RiskSignificance.LOW }] }, 2);

    const updated = db.rows(ProjectSesRisk).find((r: any) => r.riskId === risk.riskId);
    expect(updated.validatorSignificance).toBe(RiskSignificance.LOW);

    const history = db
      .rows(ProjectSesAssessment)
      .filter((r: any) => r.scope === AssessmentScope.RISK);
    expect(history).toHaveLength(2);
  });

  it("leaves the cache untouched when a risk gets no review", async () => {
    await submitRegister();
    const risks = db.rows(ProjectSesRisk);

    await verify({ riskReviews: [{ riskId: risks[0].riskId, significance: RiskSignificance.HIGH }] });

    const other = db.rows(ProjectSesRisk).find((r: any) => r.riskId === risks[1].riskId);
    expect(other.validatorSignificance).toBeUndefined();
  });
});

// ----------------------------------------------------------------- resolving by activity

// What a reopened Verification Report resolves the register by, once navigation state - which a
// refresh or a direct link loses - cannot be trusted. activityId is a column on the document
// itself, not something the caller has to carry across a reload.
describe("getRecordForActivity", () => {
  it("finds the current register for the activity", async () => {
    await submitRegister();

    const response = await queryService.getRecordForActivity(301, pdAdmin);

    expect(response.data).not.toBeNull();
    expect(response.data.risks).toHaveLength(2);
  });

  it("follows a correction to the newest revision, not the one first opened", async () => {
    await submitRegister();
    const v1 = db.rows(ProjectSesRecord)[0];
    await service.projectFromMonitoringReport(
      registerPayload(),
      context({ sourceDocumentVersion: 2 }),
      pdAdmin,
      db.manager
    );

    const response = await queryService.getRecordForActivity(301, pdAdmin);

    expect(response.data.recordId).not.toBe(v1.recordId);
    expect(response.data.isLatest).toBe(true);
  });

  it("returns an empty body for an activity with no register", async () => {
    const response = await queryService.getRecordForActivity(999999, pdAdmin);

    expect(response.data).toBeNull();
  });

  it("refuses a developer from another company", async () => {
    await submitRegister();
    const otherDeveloper = {
      id: 13,
      name: "rival developer admin",
      companyId: 99,
      companyRole: CompanyRole.PROJECT_DEVELOPER,
      role: Role.Admin,
    };

    await expect(
      queryService.getRecordForActivity(301, otherDeveloper)
    ).rejects.toThrow();
  });
});

// ----------------------------------------------------------------- the final category
//
// The project's overall category for the period is the highest of its Active risks' ratings,
// and the certifier's rating is the one each risk is held to. The fixture register files two
// risks: Substantial and Moderate, so it starts out Substantial.

describe("the overall category follows the certifier's verdicts", () => {
  const recordRow = () => db.rows(ProjectSesRecord)[0];
  const risks = () => db.rows(ProjectSesRisk);

  it("starts from the developer's ratings at submit", async () => {
    await submitRegister();

    expect(recordRow().derivedRiskCategory).toBe(OverallRiskCategory.SUBSTANTIAL);
  });

  it("rises when the certifier rates a risk higher than the developer did", async () => {
    await submitRegister();
    const moderate = risks()[1];

    await verify({
      riskReviews: [{ riskId: moderate.riskId, significance: RiskSignificance.HIGH }],
    });

    expect(recordRow().derivedRiskCategory).toBe(OverallRiskCategory.HIGH);
  });

  it("falls when the certifier downgrades the risk that set the category", async () => {
    await submitRegister();
    const substantial = risks()[0];

    await verify({
      riskReviews: [{ riskId: substantial.riskId, significance: RiskSignificance.LOW }],
    });

    // Moderate, from the second risk - which the certifier said nothing about, so it still
    // contributes the developer's rating. Not Low: the overall category is the highest of the
    // final ratings, not the last one filed.
    expect(recordRow().derivedRiskCategory).toBe(OverallRiskCategory.MODERATE);
  });

  it("is not disturbed by indicator ratings or a remark alone", async () => {
    await submitRegister();
    const indicator = db.rows(ProjectSesIndicator)[0];

    await verify({
      remarks: "Reviewed.",
      indicatorRatings: [{ indicatorId: indicator.indicatorId, rating: AssessmentRating.FAIL }],
    });

    // A failed indicator is a finding against one measure, not a re-rating of the risk. Only a
    // risk verdict moves the category.
    expect(recordRow().derivedRiskCategory).toBe(OverallRiskCategory.SUBSTANTIAL);
  });

  it("re-rolls on a resubmitted verification report, taking the newest verdict", async () => {
    await submitRegister();
    const substantial = risks()[0];

    await verify({
      riskReviews: [{ riskId: substantial.riskId, significance: RiskSignificance.HIGH }],
    });
    expect(recordRow().derivedRiskCategory).toBe(OverallRiskCategory.HIGH);

    await verify(
      { riskReviews: [{ riskId: substantial.riskId, significance: RiskSignificance.LOW }] },
      2
    );

    // The assessment log keeps both verdicts; the category follows the current one.
    expect(recordRow().derivedRiskCategory).toBe(OverallRiskCategory.MODERATE);
  });
});
