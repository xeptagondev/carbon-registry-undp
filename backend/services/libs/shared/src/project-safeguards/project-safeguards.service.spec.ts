import { ProjectSafeguardsService } from "./project-safeguards.service";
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
import { ProjectSesMeasure } from "../entities/project.ses.measure.entity";
import { ProjectSesIndicator } from "../entities/project.ses.indicator.entity";
import { ProjectSesEvidence } from "../entities/project.ses.evidence.entity";

import { ProjectSectorEnum } from "../enum/project.sector.enum";
import { InfSectorEnum } from "../enum/inf.sector.enum";
import { OverallRiskCategory } from "../enum/overall.risk.category.enum";
import { SesStandard } from "../enum/ses.standard.enum";
import { RiskSignificance } from "../enum/risk.significance.enum";
import { RiskIndicatorUnit } from "../enum/risk.indicator.enum";
import {
  EvidenceOwnerScope,
  MeasureTiming,
  SesItemOrigin,
  SesRecordStatus,
  SesRiskCategorySource,
  SesRiskState,
} from "../enum/project.ses.enum";
import {
  RiskProfileItemType,
  RiskProfileReviewStatus,
} from "../enum/risk.profile.enum";

import {
  db,
  ledger,
  resetDb,
  helperService,
  row,
} from "../risk-profile-template/risk-profile-fake-db";
import {
  context,
  MONITORING_DOC,
  pdAdmin,
  PROJECT_REF,
  registerPayload,
} from "./project-safeguards-fake-db";

// The projection: one monitoring report's safeguards step becoming six tables of rows.
//
// These assert on ROWS rather than on calls, for the reason the step 1 harness gives - what is
// worth protecting here is which rows a submission produces and what they contain, and a
// mock-call assertion would pass happily while the data was wrong.

let service: ProjectSafeguardsService;
let reviewQueue: RiskProfileReviewQueueService;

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
  reviewQueue = new RiskProfileReviewQueueService(
    db.repo(RiskProfileReviewQueueEntry),
    templateService,
    itemService,
    helperService
  );
  service = new ProjectSafeguardsService(db.repo(ProjectSesRecord), reviewQueue);
});

const submit = (payload = registerPayload(), ctx = context(), user = pdAdmin) =>
  service.projectFromMonitoringReport(payload, ctx, user, db.manager);

// ----------------------------------------------------------------- projection

describe("projectFromMonitoringReport", () => {
  it("writes a record, its risks, measures, indicators and evidence", async () => {
    await submit();

    expect(db.rows(ProjectSesRecord)).toHaveLength(1);
    expect(db.rows(ProjectSesRisk)).toHaveLength(2);
    expect(db.rows(ProjectSesMeasure)).toHaveLength(2);
    expect(db.rows(ProjectSesIndicator)).toHaveLength(2);
    // One screening document on the record, one file behind the first indicator.
    expect(db.rows(ProjectSesEvidence)).toHaveLength(2);
  });

  it("denormalises the counts onto the record", async () => {
    await submit();

    const record = row(ProjectSesRecord);
    expect(record.riskCount).toBe(2);
    expect(record.measureCount).toBe(2);
    expect(record.indicatorCount).toBe(2);
  });

  it("numbers risks, measures and indicators from 1 within their parent", async () => {
    await submit();

    expect(db.rows(ProjectSesRisk).map((r) => r.seq)).toEqual([1, 2]);
    // Each risk has one measure and one indicator, so both restart at 1 rather than
    // continuing 1, 2 across the record.
    expect(db.rows(ProjectSesMeasure).map((m) => m.seq)).toEqual([1, 1]);
    expect(db.rows(ProjectSesIndicator).map((i) => i.seq)).toEqual([1, 1]);
  });

  it("takes the sector from the project, not from the payload", async () => {
    // A client claiming a different sector would otherwise file the register under a library
    // the project was never screened against.
    await submit(registerPayload({ sector: ProjectSectorEnum.FORESTRY }));

    expect(row(ProjectSesRecord).sector).toBe(ProjectSectorEnum.AGRICULTURE);
  });

  it("keeps profile codes on profile rows and leaves them off custom rows", async () => {
    await submit();

    const [profileRisk, customRisk] = db.rows(ProjectSesRisk);
    expect(profileRisk.profileRiskCode).toBe("R01");
    expect(profileRisk.profileActivityCode).toBe("A1");
    expect(customRisk.profileRiskCode).toBeUndefined();
    expect(customRisk.profileActivityCode).toBeUndefined();
  });

  it("drops profile codes a client sends on a custom row", async () => {
    // Codes only mean something against the pinned version. A code on a Custom row would make
    // the register group a developer's own wording under a library item it is not.
    const payload = registerPayload();
    payload.risks[1].profileRiskCode = "R99";

    await submit(payload);

    expect(db.rows(ProjectSesRisk)[1].profileRiskCode).toBeUndefined();
  });

  it("keeps the activity code on a risk the developer wrote themselves", async () => {
    // The activity's origin is its own. A developer may write their own risk under an activity
    // the registry published, and tying the code to the risk's origin would throw away the one
    // code the register can still group that risk by.
    const payload = registerPayload();
    payload.risks[1].profileActivityCode = "A1";
    payload.risks[1].activityText = "Land preparation";

    await submit(payload);

    const customRisk = db.rows(ProjectSesRisk)[1];
    expect(customRisk.origin).toBe(SesItemOrigin.CUSTOM);
    expect(customRisk.profileRiskCode).toBeUndefined();
    expect(customRisk.profileActivityCode).toBe("A1");
  });

  it("snapshots the statement and activity text rather than only referencing them", async () => {
    await submit();

    const risk = db.rows(ProjectSesRisk)[0];
    expect(risk.statement).toBe(
      "Loss of access to grazing land for pastoralist households"
    );
    expect(risk.activityText).toBe("Land preparation");
  });

  it("scopes an indicator to the measure its payload position named", async () => {
    await submit();

    const measure = db.rows(ProjectSesMeasure)[0];
    const indicator = db.rows(ProjectSesIndicator)[0];
    expect(indicator.measureId).toBe(measure.measureId);
  });

  it("leaves an indicator unattributed when no measure position was sent", async () => {
    await submit();

    expect(db.rows(ProjectSesIndicator)[1].measureId).toBeUndefined();
  });
});

// ----------------------------------------------------------------- derived values

describe("derived values", () => {
  it("stores the matrix's suggestion alongside the developer's own choice", async () => {
    await submit();

    const risk = db.rows(ProjectSesRisk)[0];
    // impact 4, probability 3 -> Substantial under the proposed bands.
    expect(risk.suggestedSignificance).toBe(RiskSignificance.SUBSTANTIAL);
    expect(risk.significance).toBe(RiskSignificance.SUBSTANTIAL);
  });

  it("records a departure from the matrix rather than correcting it", async () => {
    // The whole reason both columns exist: a developer may rate a risk lower than the grid
    // does, and that is a reviewable judgement, not an error to be overwritten.
    const payload = registerPayload();
    payload.risks[0].significance = RiskSignificance.LOW;

    await submit(payload);

    const risk = db.rows(ProjectSesRisk)[0];
    expect(risk.suggestedSignificance).toBe(RiskSignificance.SUBSTANTIAL);
    expect(risk.significance).toBe(RiskSignificance.LOW);
  });

  it("ignores a suggestion the client tries to send", async () => {
    const payload = registerPayload() as any;
    payload.risks[0].suggestedSignificance = RiskSignificance.LOW;

    await submit(payload);

    expect(db.rows(ProjectSesRisk)[0].suggestedSignificance).toBe(
      RiskSignificance.SUBSTANTIAL
    );
  });

  it("derives the record's category from the most serious active risk", async () => {
    await submit();

    // Substantial and Moderate -> Substantial.
    expect(row(ProjectSesRecord).derivedRiskCategory).toBe(
      OverallRiskCategory.SUBSTANTIAL
    );
  });

  it("excludes closed risks from the derived category", async () => {
    const payload = registerPayload();
    payload.risks[0].state = SesRiskState.CLOSED;

    await submit(payload);

    expect(row(ProjectSesRecord).derivedRiskCategory).toBe(
      OverallRiskCategory.MODERATE
    );
  });

  it("leaves the derived category unset when nothing was rated", async () => {
    // Deliberately not Low: a register of unrated risks has no category, and calling it Low
    // would put a reassuring value on a dashboard nobody chose.
    const payload = registerPayload();
    payload.risks.forEach((risk) => {
      risk.significance = undefined;
    });

    await submit(payload);

    expect(row(ProjectSesRecord).derivedRiskCategory).toBeUndefined();
  });

  it("unions the SES standards across risks", async () => {
    await submit();

    expect(row(ProjectSesRecord).standardsApplied.sort()).toEqual(
      [
        SesStandard.S5_DISPLACEMENT,
        SesStandard.LEAVE_NO_ONE_BEHIND,
        SesStandard.S3_COMMUNITY_HEALTH,
      ].sort()
    );
  });
});

// ----------------------------------------------------------------- reported values

describe("reported values", () => {
  it("keeps the reported value verbatim and parses a number out of it", async () => {
    await submit();

    const indicator = db.rows(ProjectSesIndicator)[0];
    expect(indicator.valueThisPeriod).toBe("22% (164 of 738 farmers geolocated)");
    expect(indicator.valueNumeric).toBe(22);
  });

  it("leaves the number unset for a unit where the value is not a number", async () => {
    const payload = registerPayload();
    payload.risks[0].indicators[0].unit = RiskIndicatorUnit.TEXT;
    payload.risks[0].indicators[0].valueThisPeriod = "Agreed at the June assembly";

    await submit(payload);

    expect(db.rows(ProjectSesIndicator)[0].valueNumeric).toBeUndefined();
  });

  it("leaves the number unset rather than zero when nothing parses", async () => {
    // A zero here reads as a measured zero on every chart that averages the column.
    const payload = registerPayload();
    payload.risks[0].indicators[0].valueThisPeriod = "not yet measured";

    await submit(payload);

    const indicator = db.rows(ProjectSesIndicator)[0];
    expect(indicator.valueThisPeriod).toBe("not yet measured");
    expect(indicator.valueNumeric).toBeUndefined();
  });

  it("snapshots the criteria bands the value was reported against", async () => {
    await submit();

    expect(db.rows(ProjectSesIndicator)[0].criteria).toEqual({
      fail: "<50%",
      needsWork: "50-89%",
      pass: ">=90%",
    });
  });
});

// ----------------------------------------------------------------- measure timing

describe("measure timing", () => {
  it("keeps the developer's own schedule only when timing is Other", async () => {
    const payload = registerPayload();
    payload.risks[0].measures[0].timing = MeasureTiming.OTHER;
    (payload.risks[0].measures[0] as any).customTiming = "Two weeks before the wet season";

    await submit(payload);

    const measure = db.rows(ProjectSesMeasure)[0];
    expect(measure.timing).toBe(MeasureTiming.OTHER);
    expect(measure.customTiming).toBe("Two weeks before the wet season");
  });

  it("drops a stale customTiming when timing is a fixed option", async () => {
    // A developer who picks Other, types a schedule, then changes their mind back to a listed
    // option should not leave that earlier text attached to a row that never asked for it.
    const payload = registerPayload();
    payload.risks[0].measures[0].timing = MeasureTiming.BEFORE_IMPLEMENTATION;
    (payload.risks[0].measures[0] as any).customTiming = "left over from an earlier edit";

    await submit(payload);

    const measure = db.rows(ProjectSesMeasure)[0];
    expect(measure.timing).toBe(MeasureTiming.BEFORE_IMPLEMENTATION);
    expect(measure.customTiming).toBeUndefined();
  });
});

// ----------------------------------------------------------------- evidence

describe("evidence", () => {
  it("attaches the screening document to the record and points the record at it", async () => {
    await submit();

    const screening = db
      .rows(ProjectSesEvidence)
      .find((e) => e.ownerScope === EvidenceOwnerScope.RECORD);
    const record = row(ProjectSesRecord);

    expect(screening.ownerId).toBe(record.recordId);
    expect(record.screeningDocumentRefId).toBe(screening.evidenceId);
  });

  it("stores a bare storage key, never a resolved URL", async () => {
    // The client echoes back whatever URL the file-url interceptor resolved on the way out.
    // Storing that would pin the row to one storage backend and one signing lifetime.
    const payload = registerPayload();
    payload.risks[0].indicators[0].evidence[0].storageKey =
      "https://example.test/files/documents/agreements_q4.pdf";

    await submit(payload);

    const indicatorEvidence = db
      .rows(ProjectSesEvidence)
      .find((e) => e.ownerScope === EvidenceOwnerScope.INDICATOR);
    expect(indicatorEvidence.storageKey).not.toContain("http");
  });

  it("skips an evidence row carrying neither a file nor a link", async () => {
    // An empty row reads on the register as evidence that exists.
    const payload = registerPayload();
    payload.risks[0].indicators[0].evidence = [{ title: "To be collected" }];

    await submit(payload);

    expect(
      db.rows(ProjectSesEvidence).filter((e) => e.ownerScope === EvidenceOwnerScope.INDICATOR)
    ).toHaveLength(0);
  });
});

// ----------------------------------------------------------------- review queue

describe("review queue", () => {
  it("queues exactly one entry per custom row", async () => {
    await submit();

    const entries = db.rows(RiskProfileReviewQueueEntry);
    // One custom risk, one custom measure, one custom indicator.
    expect(entries).toHaveLength(3);
    expect(entries.map((e) => e.itemType).sort()).toEqual(
      [
        RiskProfileItemType.INDICATOR,
        RiskProfileItemType.MEASURE,
        RiskProfileItemType.RISK,
      ].sort()
    );
    expect(entries.every((e) => e.status === RiskProfileReviewStatus.PENDING)).toBe(true);
  });

  it("queues an activity the developer typed", async () => {
    // An activity with no code beside filled wording is the developer's own, and is a library
    // candidate in its own right - otherwise the sector's activity list can never grow from
    // what projects actually report.
    const payload = registerPayload();
    payload.risks[1].activityText = "Seasonal labour camp operation";

    await submit(payload);

    const activities = db
      .rows(RiskProfileReviewQueueEntry)
      .filter((e) => e.itemType === RiskProfileItemType.ACTIVITY);
    expect(activities).toHaveLength(1);
    expect(activities[0].submittedText).toBe("Seasonal labour camp operation");
    expect(activities[0].status).toBe(RiskProfileReviewStatus.PENDING);
  });

  it("queues nothing for an activity the registry already published", async () => {
    // The first fixture risk carries A1 and its snapshot text. A code means the library already
    // has it, so queueing the snapshot would hand the curator back their own wording.
    await submit();

    expect(
      db.rows(RiskProfileReviewQueueEntry).filter(
        (e) => e.itemType === RiskProfileItemType.ACTIVITY
      )
    ).toHaveLength(0);
  });

  it("queues nothing for profile-sourced rows", async () => {
    const payload = registerPayload();
    payload.risks = [payload.risks[0]];

    await submit(payload);

    expect(db.rows(RiskProfileReviewQueueEntry)).toHaveLength(0);
  });

  it("writes the queue entry id back onto the row that raised it", async () => {
    await submit();

    const customRisk = db.rows(ProjectSesRisk)[1];
    expect(customRisk.reviewQueueEntryId).toBeDefined();
    expect(
      db.rows(RiskProfileReviewQueueEntry).some(
        (e) => e.entryId === customRisk.reviewQueueEntryId
      )
    ).toBe(true);
  });

  it("does not duplicate entries when the same report version is re-submitted", async () => {
    // The producer re-runs on every re-save. Without the sourceKey the queue fills with
    // duplicates of the same sentence within days.
    await submit();
    await submit();

    expect(db.rows(RiskProfileReviewQueueEntry)).toHaveLength(3);
  });

  it("queues again for a genuinely new report version", async () => {
    // A correction carrying the same wording is a new submission the registry may want to see
    // alongside its new context, so the key includes the document version.
    await submit();
    await submit(registerPayload(), context({ sourceDocumentVersion: 2 }));

    expect(db.rows(RiskProfileReviewQueueEntry)).toHaveLength(6);
  });

  it("queues a custom row even when the sector has no template", async () => {
    // enqueue resolves templateId and leaves it null rather than dropping the entry - which is
    // the whole "no template to load, create your own" case.
    await submit();

    const entries = db.rows(RiskProfileReviewQueueEntry);
    expect(entries).toHaveLength(3);
    expect(entries.every((e) => e.templateId === null)).toBe(true);
  });

  it("ignores a custom row with no text at all", async () => {
    const payload = registerPayload();
    payload.risks[1].statement = "   ";
    payload.risks[1].measures = [];
    payload.risks[1].indicators = [];

    await submit(payload);

    expect(db.rows(RiskProfileReviewQueueEntry)).toHaveLength(0);
  });
});

// ----------------------------------------------------------------- no profile

describe("a sector with no published profile", () => {
  const noProfile = () =>
    registerPayload({
      profileAvailable: false,
      templateId: undefined,
      templateVersionId: undefined,
      templateVersionNumber: undefined,
      risks: [
        {
          origin: SesItemOrigin.CUSTOM,
          statement: "Soil disturbance near the village burial ground",
          significance: RiskSignificance.HIGH,
          measures: [{ origin: SesItemOrigin.CUSTOM, text: "Survey before any excavation" }],
          indicators: [{ origin: SesItemOrigin.CUSTOM, text: "Survey completed" }],
        },
      ],
    });

  it("still projects a record", async () => {
    await submit(noProfile());

    const record = row(ProjectSesRecord);
    expect(record.profileAvailable).toBe(false);
    expect(record.templateVersionId).toBeUndefined();
    expect(record.riskCount).toBe(1);
    expect(record.derivedRiskCategory).toBe(OverallRiskCategory.HIGH);
  });

  it("marks every row as custom", async () => {
    await submit(noProfile());

    expect(db.rows(ProjectSesRisk)[0].origin).toBe(SesItemOrigin.CUSTOM);
    expect(db.rows(ProjectSesMeasure)[0].origin).toBe(SesItemOrigin.CUSTOM);
    expect(db.rows(ProjectSesIndicator)[0].origin).toBe(SesItemOrigin.CUSTOM);
  });
});

// ----------------------------------------------------------------- absent payload

describe("a report with no safeguards step", () => {
  it("projects nothing and does not throw", async () => {
    // Every monitoring report filed before this feature.
    const result = await service.projectFromMonitoringReport(
      undefined,
      context(),
      pdAdmin,
      db.manager
    );

    expect(result).toBeUndefined();
    expect(db.rows(ProjectSesRecord)).toHaveLength(0);
  });
});

// ----------------------------------------------------------------- zero risks

describe("a register with no risks", () => {
  it("still writes a record, so the gap is visible rather than invisible", async () => {
    await submit(registerPayload({ risks: [] }));

    const record = row(ProjectSesRecord);
    expect(record.riskCount).toBe(0);
    expect(record.status).toBe(SesRecordStatus.SUBMITTED);
    // Distinguishable from "not collected": the record exists and says a profile was available.
    expect(record.profileAvailable).toBe(true);
    expect(record.derivedRiskCategory).toBeUndefined();
  });
});

// ----------------------------------------------------------------- category source

describe("overall risk category", () => {
  it("records that the category came from the PDD", async () => {
    await submit();

    const record = row(ProjectSesRecord);
    expect(record.overallRiskCategory).toBe(OverallRiskCategory.SUBSTANTIAL);
    expect(record.riskCategorySource).toBe(SesRiskCategorySource.PDD);
  });

  it("records that the developer chose it themselves", async () => {
    // A project whose PDD predates safeguards screening. The register has to be able to tell a
    // carried-over category from a typed-in one.
    await submit(
      registerPayload({
        riskCategorySource: SesRiskCategorySource.DEVELOPER,
        screeningDocument: undefined,
      })
    );

    const record = row(ProjectSesRecord);
    expect(record.riskCategorySource).toBe(SesRiskCategorySource.DEVELOPER);
    expect(record.screeningDocumentRefId).toBeUndefined();
  });
});

// ----------------------------------------------------------------- sector bridge

describe("toProjectSector", () => {
  it("passes a sector the template vocabulary shares", () => {
    expect(ProjectSafeguardsService.toProjectSector("Agriculture")).toBe(
      ProjectSectorEnum.AGRICULTURE
    );
  });

  it("bridges the vocabulary a project actually stores", () => {
    // The one that matters in production. A project is created against InfSectorEnum, so
    // project_entity.sector holds "AGRICULTURE", never "Agriculture" - comparing the two
    // directly rejected every real submission while this suite stayed green, because the
    // test above only ever fed it the template's own form.
    expect(ProjectSafeguardsService.toProjectSector("AGRICULTURE")).toBe(
      ProjectSectorEnum.AGRICULTURE
    );

    for (const stored of Object.values(InfSectorEnum)) {
      expect(() => ProjectSafeguardsService.toProjectSector(stored)).not.toThrow();
    }
  });

  it("rejects a sector no template can match", () => {
    // Fails loudly rather than filing the register under a sector no profile will be found for.
    expect(() => ProjectSafeguardsService.toProjectSector("Fisheries")).toThrow();
    expect(() => ProjectSafeguardsService.toProjectSector(undefined)).toThrow();
  });
});
