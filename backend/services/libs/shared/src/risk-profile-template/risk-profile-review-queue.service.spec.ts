import { RiskProfileReviewQueueService } from "./risk-profile-review-queue.service";
import { RiskProfileItemService } from "./risk-profile-item.service";
import { RiskProfileTemplateService } from "./risk-profile-template.service";

import { RiskProfileTemplate } from "../entities/risk.profile.template.entity";
import { RiskProfileTemplateVersion } from "../entities/risk.profile.template.version.entity";
import { RiskProfileActivity } from "../entities/risk.profile.activity.entity";
import { RiskProfileRisk } from "../entities/risk.profile.risk.entity";
import { RiskProfileMeasure } from "../entities/risk.profile.measure.entity";
import { RiskProfileIndicator } from "../entities/risk.profile.indicator.entity";
import { RiskProfileReviewQueueEntry } from "../entities/risk.profile.review.queue.entry.entity";
import { RiskProfileRiskMeasureLink } from "../entities/risk.profile.risk.measure.link.entity";
import { RiskProfileRiskIndicatorLink } from "../entities/risk.profile.risk.indicator.link.entity";

import {
  RiskProfileItemStatus,
  RiskProfileItemType,
  RiskProfileReviewStatus,
  RiskProfileSourceReportType,
  RiskProfileVersionStatus,
} from "../enum/risk.profile.enum";
import { ProjectSectorEnum } from "../enum/project.sector.enum";
import { SesStandard } from "../enum/ses.standard.enum";
import { RiskIndicatorUnit } from "../enum/risk.indicator.enum";

import {
  db,
  ledger,
  resetDb,
  dnaAdmin,
  dnaViewOnly,
  helperService,
  row,
  DEFAULT_RUBRIC,
  seedPublishableV1,
  TEMPLATE_ID,
  V1,
} from "./risk-profile-fake-db";

// Step 1 has no producer for this queue - the project-side risk register arrives in step
// 2 - so what is testable now is the contract step 2 will be written against (enqueue and
// its idempotency key) and the decisions the registry makes on entries.

let templateService: RiskProfileTemplateService;
let itemService: RiskProfileItemService;
let service: RiskProfileReviewQueueService;

beforeEach(() => {
  resetDb();
  templateService = new RiskProfileTemplateService(
    db.repo(RiskProfileTemplate),
    db.repo(RiskProfileTemplateVersion),
    db.repo(null),
    helperService,
    ledger as any
  );
  itemService = new RiskProfileItemService(
    db.repo(RiskProfileActivity),
    db.repo(RiskProfileRisk),
    db.repo(RiskProfileMeasure),
    db.repo(RiskProfileIndicator),
    templateService,
    helperService
  );
  service = new RiskProfileReviewQueueService(
    db.repo(RiskProfileReviewQueueEntry),
    templateService,
    itemService,
    helperService
  );
});

const baseEntry = {
  sector: ProjectSectorEnum.AGRICULTURE,
  itemType: RiskProfileItemType.MEASURE,
  submittedText: "Fence the water point before the dry season",
  projectRefId: "CA0004-VU",
  reportType: RiskProfileSourceReportType.PDD,
  submittedBy: "developer@example.test",
};

// A published V1 plus an open V2 draft: what the registry is in when it triages the queue.
async function withOpenDraft(): Promise<string> {
  seedPublishableV1();
  return (await templateService.createDraft(TEMPLATE_ID, dnaAdmin)).data.versionId;
}

// ----------------------------------------------------------------- enqueue

describe("enqueue", () => {
  it("resolves the sector's template and queues the entry as pending", async () => {
    seedPublishableV1();

    const entry = await service.enqueue({ ...baseEntry } as any);

    expect(entry).toMatchObject({
      templateId: TEMPLATE_ID,
      status: RiskProfileReviewStatus.PENDING,
    });
    expect(entry.submittedTime).toBeGreaterThan(0);
  });

  it("still captures an entry for a sector that has no template yet", async () => {
    const entry = await service.enqueue({ ...baseEntry } as any);

    // Dropping it would lose a developer's submission because of a registry gap they
    // cannot see; it is held until a template exists.
    expect(entry.templateId).toBeNull();
    expect(db.find(RiskProfileReviewQueueEntry).length).toBe(1);
  });

  it("treats a repeated sourceKey as success rather than a duplicate", async () => {
    seedPublishableV1();
    const key = "report-7:R01:hash-abc";

    const first = await service.enqueue({ ...baseEntry, sourceKey: key } as any);
    const second = await service.enqueue({
      ...baseEntry,
      sourceKey: key,
      submittedText: "re-saved, slightly reworded",
    } as any);

    // The producer re-runs on every re-save of a report. Without this the queue would
    // fill with copies of the same sentence within days of step 2 shipping.
    expect(second.entryId).toBe(first.entryId);
    expect(db.find(RiskProfileReviewQueueEntry).length).toBe(1);
    expect(row(RiskProfileReviewQueueEntry).submittedText).toBe(baseEntry.submittedText);
  });

  it("queues separately when no sourceKey is given", async () => {
    seedPublishableV1();
    await service.enqueue({ ...baseEntry } as any);
    await service.enqueue({ ...baseEntry } as any);
    expect(db.find(RiskProfileReviewQueueEntry).length).toBe(2);
  });
});

// ----------------------------------------------------------------- reads

describe("reads", () => {
  it("counts only pending entries, optionally for one template", async () => {
    seedPublishableV1();
    const pending = await service.enqueue({ ...baseEntry } as any);
    await service.enqueue({ ...baseEntry, sourceKey: "k2" } as any);
    db.find(RiskProfileReviewQueueEntry, { entryId: pending.entryId })[0].status =
      RiskProfileReviewStatus.REJECTED;

    expect((await service.pendingCount()).data).toEqual({ pending: 1 });
    expect((await service.pendingCount(TEMPLATE_ID)).data).toEqual({ pending: 1 });
  });

  it("refuses an entry id that does not exist", async () => {
    await expect(service.get("nope")).rejects.toThrow(/reviewEntryNotFound:nope/);
  });
});

// ----------------------------------------------------------------- addToDraft

describe("addToDraft", () => {
  it("creates a measure in the draft and links it to the risk the entry came from", async () => {
    const draftId = await withOpenDraft();
    const entry = await service.enqueue({
      ...baseEntry,
      linkedToType: RiskProfileItemType.RISK,
      linkedToCodes: ["R01"],
    } as any);

    const res = await service.addToDraft(
      { entryId: entry.entryId, description: "Fence the water point" },
      dnaAdmin
    );

    // Created through the same service the editor uses, so the code, the validation and
    // the draft-only rule are identical to a hand-typed item.
    expect(res.data.item).toMatchObject({
      code: "M02",
      versionId: draftId,
      description: "Fence the water point",
      status: RiskProfileItemStatus.ACTIVE,
    });
    expect(res.data.entry).toMatchObject({
      status: RiskProfileReviewStatus.ADDED,
      resultingItemCode: "M02",
      resultingVersionId: draftId,
      reviewedBy: "registry admin",
    });
    // Added to what the risk already had, not substituted for it.
    expect(
      db
        .find(RiskProfileRiskMeasureLink, { versionId: draftId, riskCode: "R01" })
        .map((l: any) => l.measureCode)
        .sort()
    ).toEqual(["M01", "M02"]);
  });

  it("creates a risk under the activity the reviewer chooses", async () => {
    await withOpenDraft();
    const entry = await service.enqueue({
      ...baseEntry,
      itemType: RiskProfileItemType.RISK,
      linkedToType: RiskProfileItemType.ACTIVITY,
      linkedToCodes: ["A1"],
    } as any);

    const res = await service.addToDraft(
      {
        entryId: entry.entryId,
        description: "Seasonal loss of water access",
        sesStandards: [SesStandard.S5_DISPLACEMENT],
      },
      dnaAdmin
    );

    expect(res.data.item).toMatchObject({ code: "R02", activityCode: "A1" });
  });

  // The one part of a custom risk the developer already structures. They pick the standards on
  // the monitoring form, so the entry carries them and the reviewer starts from that choice
  // instead of making it again.
  it("carries the SES standards the developer picked, and lets the reviewer override them", async () => {
    const draftId = await withOpenDraft();
    const entry = await service.enqueue({
      ...baseEntry,
      itemType: RiskProfileItemType.RISK,
      linkedToType: RiskProfileItemType.ACTIVITY,
      linkedToCodes: ["A1"],
      submittedSesStandards: [SesStandard.S5_DISPLACEMENT],
    } as any);

    expect(entry.submittedSesStandards).toEqual([SesStandard.S5_DISPLACEMENT]);

    // No sesStandards from the reviewer: the developer's choice stands.
    await service.addToDraft(
      { entryId: entry.entryId, description: "Seasonal loss of water access" },
      dnaAdmin
    );

    expect(
      db.find(RiskProfileRisk, { versionId: draftId, code: "R02" })[0]?.sesStandards
    ).toEqual([SesStandard.S5_DISPLACEMENT]);

    // A reviewer who does choose overrides it rather than adding to it.
    const second = await service.enqueue({
      ...baseEntry,
      itemType: RiskProfileItemType.RISK,
      submittedText: "A different risk entirely",
      sourceKey: "doc:1:risk:2:beef",
      linkedToType: RiskProfileItemType.ACTIVITY,
      linkedToCodes: ["A1"],
      submittedSesStandards: [SesStandard.S5_DISPLACEMENT],
    } as any);

    await service.addToDraft(
      {
        entryId: second.entryId,
        description: "A different risk entirely",
        sesStandards: [SesStandard.S1_BIODIVERSITY],
      },
      dnaAdmin
    );

    expect(
      db.find(RiskProfileRisk, { versionId: draftId, code: "R03" })[0]?.sesStandards
    ).toEqual([SesStandard.S1_BIODIVERSITY]);
  });

  // The reviewer fills these in while adding: the entry is one sentence, so a risk raised
  // from the queue would otherwise land in the library with nothing suggested under it.
  it("gives a new risk the measures and indicators the reviewer picks", async () => {
    const draftId = await withOpenDraft();
    const entry = await service.enqueue({
      ...baseEntry,
      itemType: RiskProfileItemType.RISK,
      linkedToType: RiskProfileItemType.ACTIVITY,
      linkedToCodes: ["A1"],
    } as any);

    await service.addToDraft(
      {
        entryId: entry.entryId,
        description: "Seasonal loss of water access",
        sesStandards: [SesStandard.S5_DISPLACEMENT],
        measureCodes: ["M01"],
        indicatorCodes: ["SES1"],
      },
      dnaAdmin
    );

    expect(
      db
        .find(RiskProfileRiskMeasureLink, { versionId: draftId, riskCode: "R02" })
        .map((l: any) => l.measureCode)
    ).toEqual(["M01"]);
    expect(
      db
        .find(RiskProfileRiskIndicatorLink, { versionId: draftId, riskCode: "R02" })
        .map((l: any) => l.indicatorCode)
    ).toEqual(["SES1"]);
  });

  // A developer who picks "Other" for the project activity raises one of these. Until the
  // monitoring form offered that option no entry could be an activity, and this path threw
  // reviewTypeMismatch outright.
  it("creates an activity from a developer's own project activity", async () => {
    const draftId = await withOpenDraft();
    const entry = await service.enqueue({
      ...baseEntry,
      itemType: RiskProfileItemType.ACTIVITY,
      submittedText: "Rehabilitating degraded irrigation canals",
    } as any);

    const res = await service.addToDraft(
      {
        entryId: entry.entryId,
        name: "Canal rehabilitation",
        description: "Rehabilitating degraded irrigation canals",
      },
      dnaAdmin
    );

    expect(res.data.item).toMatchObject({ name: "Canal rehabilitation" });
    expect(
      db
        .find(RiskProfileActivity, { versionId: draftId })
        .map((a: any) => a.name)
    ).toContain("Canal rehabilitation");
  });

  // The short label is the one thing the entry cannot supply, so it is required here rather
  // than defaulted to the developer's whole sentence.
  it("refuses an activity entry without a short name", async () => {
    await withOpenDraft();
    const entry = await service.enqueue({
      ...baseEntry,
      itemType: RiskProfileItemType.ACTIVITY,
    } as any);

    await expect(
      service.addToDraft(
        { entryId: entry.entryId, description: "An activity the registry has not published" },
        dnaAdmin
      )
    ).rejects.toThrow(/activityNameRequired/);
  });

  it("carries an indicator's submitted unit, target and verification means across", async () => {
    const draftId = await withOpenDraft();
    const entry = await service.enqueue({
      ...baseEntry,
      itemType: RiskProfileItemType.INDICATOR,
      submittedUnit: RiskIndicatorUnit.COUNT,
      submittedTarget: "All affected households",
      submittedMeansOfVerification: ["Household survey"],
      linkedToType: RiskProfileItemType.RISK,
      linkedToCodes: ["R01"],
    } as any);

    const res = await service.addToDraft(
      {
        entryId: entry.entryId,
        description: "Households with restored access",
        ...DEFAULT_RUBRIC,
      },
      dnaAdmin
    );

    // The reviewer may override any of these; omitted, the developer's own values stand.
    expect(res.data.item).toMatchObject({
      code: "SES2",
      unit: RiskIndicatorUnit.COUNT,
      target: "All affected households",
      meansOfVerification: ["Household survey"],
    });
    expect(
      db
        .find(RiskProfileRiskIndicatorLink, { versionId: draftId, riskCode: "R01" })
        .map((l: any) => l.indicatorCode)
    ).toEqual(["SES1", "SES2"]);
  });

  it("refuses to add an indicator entry without a type and criteria", async () => {
    await withOpenDraft();
    const entry = await service.enqueue({
      ...baseEntry,
      itemType: RiskProfileItemType.INDICATOR,
      submittedUnit: RiskIndicatorUnit.COUNT,
      linkedToType: RiskProfileItemType.RISK,
      linkedToCodes: ["R01"],
    } as any);

    await expect(
      service.addToDraft(
        { entryId: entry.entryId, description: "Households with restored access" },
        dnaAdmin
      )
    ).rejects.toThrow(/indicatorRubricRequired/);
  });

  it("refuses when the template has no open draft", async () => {
    seedPublishableV1();
    const entry = await service.enqueue({ ...baseEntry } as any);

    // The UI turns this into "Create draft V8 first": an entry can only be folded into a
    // draft, never into the published version projects are already reading.
    await expect(
      service.addToDraft({ entryId: entry.entryId, description: "x" }, dnaAdmin)
    ).rejects.toThrow(/reviewNeedsDraft/);
    expect(row(RiskProfileReviewQueueEntry).status).toBe(
      RiskProfileReviewStatus.PENDING
    );
    expect(db.find(RiskProfileMeasure, { versionId: V1 }).length).toBe(1);
  });

  it("refuses when the sector still has no template", async () => {
    const entry = await service.enqueue({ ...baseEntry } as any);
    await expect(
      service.addToDraft({ entryId: entry.entryId, description: "x" }, dnaAdmin)
    ).rejects.toThrow(/templateNotFoundForSector/);
  });

  it("refuses an entry that has already been decided", async () => {
    await withOpenDraft();
    const entry = await service.enqueue({ ...baseEntry } as any);
    await service.reject(
      { entryId: entry.entryId, rejectReason: "already covered by M01" },
      dnaAdmin
    );

    await expect(
      service.addToDraft({ entryId: entry.entryId, description: "x" }, dnaAdmin)
    ).rejects.toThrow(/reviewEntryNotPending/);
  });

  it("refuses a caller without manage rights", async () => {
    await withOpenDraft();
    const entry = await service.enqueue({ ...baseEntry } as any);
    await expect(
      service.addToDraft({ entryId: entry.entryId, description: "x" }, dnaViewOnly)
    ).rejects.toThrow(/noManagePermission/);
  });
});

// ----------------------------------------------------------------- reject

describe("reject", () => {
  it("stores the reason that is shared with the submitter", async () => {
    await withOpenDraft();
    const entry = await service.enqueue({ ...baseEntry } as any);

    const res = await service.reject(
      {
        entryId: entry.entryId,
        rejectReason: "  Already covered by M01  ",
        reviewNote: "told the developer by email",
      },
      dnaAdmin
    );

    expect(res.data).toMatchObject({
      status: RiskProfileReviewStatus.REJECTED,
      rejectReason: "Already covered by M01",
      reviewNote: "told the developer by email",
      reviewedBy: "registry admin",
    });
    expect(res.data.reviewedTime).toBeGreaterThan(0);
  });

  it("requires a reason", async () => {
    const entry = await service.enqueue({ ...baseEntry } as any);
    await expect(
      service.reject({ entryId: entry.entryId, rejectReason: "   " }, dnaAdmin)
    ).rejects.toThrow(/reviewRejectReasonRequired/);
  });

  it("refuses a second decision on the same entry", async () => {
    const entry = await service.enqueue({ ...baseEntry } as any);
    await service.reject({ entryId: entry.entryId, rejectReason: "no" }, dnaAdmin);

    // One conditional UPDATE decides the entry, so the second click cannot overwrite the
    // first reviewer's decision.
    await expect(
      service.reject({ entryId: entry.entryId, rejectReason: "also no" }, dnaAdmin)
    ).rejects.toThrow(/reviewEntryNotPending/);
    expect(row(RiskProfileReviewQueueEntry).rejectReason).toBe("no");
  });

  it("tells a missing entry apart from one already decided", async () => {
    await expect(
      service.reject({ entryId: "nope", rejectReason: "no" }, dnaAdmin)
    ).rejects.toThrow(/reviewEntryNotFound/);
  });

  it("leaves the draft untouched", async () => {
    const draftId = await withOpenDraft();
    const entry = await service.enqueue({ ...baseEntry } as any);
    const before = db.find(RiskProfileMeasure, { versionId: draftId }).length;

    await service.reject({ entryId: entry.entryId, rejectReason: "no" }, dnaAdmin);

    expect(db.find(RiskProfileMeasure, { versionId: draftId }).length).toBe(before);
    expect(row(RiskProfileTemplateVersion, { versionId: draftId }).status).toBe(
      RiskProfileVersionStatus.DRAFT
    );
  });
});
