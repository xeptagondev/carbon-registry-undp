import { HttpStatus } from "@nestjs/common";

import { RiskProfileItemService } from "./risk-profile-item.service";
import { RiskProfileTemplateService } from "./risk-profile-template.service";

import { RiskProfileTemplate } from "../entities/risk.profile.template.entity";
import { RiskProfileTemplateVersion } from "../entities/risk.profile.template.version.entity";
import { RiskProfileActivity } from "../entities/risk.profile.activity.entity";
import { RiskProfileRisk } from "../entities/risk.profile.risk.entity";
import { RiskProfileMeasure } from "../entities/risk.profile.measure.entity";
import { RiskProfileIndicator } from "../entities/risk.profile.indicator.entity";
import { RiskProfileRiskMeasureLink } from "../entities/risk.profile.risk.measure.link.entity";
import { RiskProfileRiskIndicatorLink } from "../entities/risk.profile.risk.indicator.link.entity";

import {
  RiskProfileItemStatus,
  RiskProfileVersionStatus,
} from "../enum/risk.profile.enum";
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
  seedActivity,
  seedIndicator,
  seedMeasure,
  seedPublishableV1,
  seedRisk,
  seedTemplate,
  seedVersion,
  TEMPLATE_ID,
  V1,
  V2,
} from "./risk-profile-fake-db";

// Item writes are where the versioning model is actually enforced, so these tests are
// mostly about refusals: a write aimed at a published version, a reference to a code that
// is not in the same version, an archive that would strand content. Each one is a rule
// the schema cannot express.

let templateService: RiskProfileTemplateService;
let service: RiskProfileItemService;

beforeEach(() => {
  resetDb();
  templateService = new RiskProfileTemplateService(
    db.repo(RiskProfileTemplate),
    db.repo(RiskProfileTemplateVersion),
    db.repo(null),
    helperService,
    ledger as any
  );
  service = new RiskProfileItemService(
    db.repo(RiskProfileActivity),
    db.repo(RiskProfileRisk),
    db.repo(RiskProfileMeasure),
    db.repo(RiskProfileIndicator),
    templateService,
    helperService
  );
});

// An open V2 draft cloned from the published V1 - the state the editor is in whenever an
// admin is actually changing anything.
async function openDraft(): Promise<string> {
  seedPublishableV1();
  return (await templateService.createDraft(TEMPLATE_ID, dnaAdmin)).data.versionId;
}

// A brand-new template whose V1 draft has never been published, for the simplest cases.
function freshDraft(): string {
  seedTemplate({ activeVersionId: null, draftVersionId: V1 });
  seedVersion(V1, 1, RiskProfileVersionStatus.DRAFT);
  return V1;
}

const linkedMeasures = (versionId: string, riskCode: string) =>
  db
    .find(RiskProfileRiskMeasureLink, { versionId, riskCode })
    .map((l) => l.measureCode)
    .sort();

const linkedIndicators = (versionId: string, riskCode: string) =>
  db
    .find(RiskProfileRiskIndicatorLink, { versionId, riskCode })
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((l) => l.indicatorCode);

// ----------------------------------------------------------------- kind guard

describe("item kind", () => {
  it("refuses a kind that is not one of the four", async () => {
    await expect(service.get("hazard", "x")).rejects.toThrow(/invalidItemKind:hazard/);
    await expect(
      service.archive({ id: "x", kind: "hazard", reason: "r" }, dnaAdmin)
    ).rejects.toThrow(/invalidItemKind/);
  });
});

// ----------------------------------------------------------------- create

describe("create", () => {
  it("allocates the next code and writes into the open draft", async () => {
    const versionId = freshDraft();

    const res = await service.createActivity(
      {
        templateId: TEMPLATE_ID,
        name: "  Land clearing  ",
        description: "  Clearing vegetation from the project site  ",
      },
      dnaAdmin
    );

    expect(res.statusCode).toBe(HttpStatus.CREATED);
    expect(res.data).toMatchObject({
      code: "A1",
      codeSeq: 1,
      versionId,
      name: "Land clearing",
      description: "Clearing vegetation from the project site",
      status: RiskProfileItemStatus.ACTIVE,
      revisedInVersion: 1,
    });
    expect(db.find(RiskProfileActivity, { versionId }).length).toBe(1);
  });

  it("records who last saved the draft, so the list page need not scan the item tables", async () => {
    const versionId = freshDraft();
    await service.createMeasure(
      { templateId: TEMPLATE_ID, description: "Grievance mechanism" },
      dnaAdmin
    );
    expect(row(RiskProfileTemplateVersion, { versionId })).toMatchObject({
      lastSavedBy: "registry admin",
    });
  });

  it("defaults sortOrder to the code sequence and honours an explicit one", async () => {
    freshDraft();
    const first = await service.createActivity(
      { templateId: TEMPLATE_ID, name: "A", description: "A" },
      dnaAdmin
    );
    const second = await service.createActivity(
      { templateId: TEMPLATE_ID, name: "B", description: "B", sortOrder: 0 },
      dnaAdmin
    );
    expect(first.data.sortOrder).toBe(1);
    expect(second.data.sortOrder).toBe(0);
  });

  it("refuses when the template has no open draft", async () => {
    seedPublishableV1();
    await expect(
      service.createActivity(
        { templateId: TEMPLATE_ID, name: "A", description: "A" },
        dnaAdmin
      )
    ).rejects.toThrow(/noDraft/);
    expect(db.find(RiskProfileActivity, { versionId: V1 }).length).toBe(1);
  });

  it("refuses a caller without manage rights", async () => {
    freshDraft();
    await expect(
      service.createActivity(
        { templateId: TEMPLATE_ID, name: "A", description: "A" },
        dnaViewOnly
      )
    ).rejects.toThrow(/noManagePermission/);
    expect(db.find(RiskProfileActivity).length).toBe(0);
  });

  it("writes an indicator's unit, target and cleaned means of verification", async () => {
    freshDraft();

    const res = await service.createIndicator(
      {
        templateId: TEMPLATE_ID,
        description: "Households compensated",
        unit: RiskIndicatorUnit.PERCENTAGE,
        target: "  100%  ",
        meansOfVerification: ["Field visit", " Field visit ", "", "  ", "Payment record"],
        ...DEFAULT_RUBRIC,
      },
      dnaAdmin
    );

    expect(res.data).toMatchObject({
      code: "SES1",
      unit: RiskIndicatorUnit.PERCENTAGE,
      target: "100%",
      // Trimmed, de-duplicated and emptied entries dropped - the array position is the
      // order shown to developers, so junk entries would be visible.
      meansOfVerification: ["Field visit", "Payment record"],
    });
  });

  it("caps an indicator's means of verification", async () => {
    freshDraft();
    await expect(
      service.createIndicator(
        {
          templateId: TEMPLATE_ID,
          description: "x",
          unit: RiskIndicatorUnit.COUNT,
          meansOfVerification: Array.from({ length: 21 }, (_, i) => `mov ${i}`),
          ...DEFAULT_RUBRIC,
        },
        dnaAdmin
      )
    ).rejects.toThrow(/tooManyMeansOfVerification:20/);
  });
});

describe("createRisk", () => {
  it("links the activity, measures and indicators by code, keeping indicator order", async () => {
    const versionId = freshDraft();
    seedActivity(versionId, "A1");
    ["M01", "M02"].forEach((c) => seedMeasure(versionId, c));
    ["SES1", "SES2", "SES3"].forEach((c) => seedIndicator(versionId, c));

    const res = await service.createRisk(
      {
        templateId: TEMPLATE_ID,
        description: "Loss of access to land",
        activityCode: "A1",
        sesStandards: [SesStandard.S5_DISPLACEMENT, SesStandard.S5_DISPLACEMENT],
        measureCodes: ["M02", "M01"],
        indicatorCodes: ["SES3", "SES1"],
      },
      dnaAdmin
    );

    expect(res.data).toMatchObject({
      code: "R01",
      activityCode: "A1",
      // De-duplicated, because the same standard twice is meaningless.
      sesStandards: [SesStandard.S5_DISPLACEMENT],
    });
    expect(linkedMeasures(versionId, "R01")).toEqual(["M01", "M02"]);
    // Indicator order is the order submitted, written to the link's sortOrder.
    expect(linkedIndicators(versionId, "R01")).toEqual(["SES3", "SES1"]);
    expect(
      db
        .find(RiskProfileRiskIndicatorLink, { versionId, riskCode: "R01" })
        .map((l) => l.sortOrder)
        .sort()
    ).toEqual([0, 1]);
  });

  it("refuses an activity code that does not exist in this version", async () => {
    const versionId = freshDraft();
    seedActivity(versionId, "A1");

    await expect(
      service.createRisk(
        {
          templateId: TEMPLATE_ID,
          description: "x",
          activityCode: "A9",
          sesStandards: [SesStandard.S5_DISPLACEMENT],
        },
        dnaAdmin
      )
    ).rejects.toThrow(/unknownCodes:Activity,A9/);
  });

  it("refuses an archived activity or measure as a new reference", async () => {
    const versionId = freshDraft();
    seedActivity(versionId, "A1");
    seedMeasure(versionId, "M01", { status: RiskProfileItemStatus.ARCHIVED });

    await expect(
      service.createRisk(
        {
          templateId: TEMPLATE_ID,
          description: "x",
          activityCode: "A1",
          sesStandards: [SesStandard.S5_DISPLACEMENT],
          measureCodes: ["M01"],
        },
        dnaAdmin
      )
    ).rejects.toThrow(/unknownCodes:Measure,M01/);
  });

  it("will not reference an item that lives in a different version", async () => {
    const draftId = await openDraft();
    // M01 exists in both V1 and the draft, but A9 exists only in V1.
    seedActivity(V1, "A9");

    await expect(
      service.createRisk(
        {
          templateId: TEMPLATE_ID,
          description: "x",
          activityCode: "A9",
          sesStandards: [SesStandard.S5_DISPLACEMENT],
        },
        dnaAdmin
      )
    ).rejects.toThrow(/unknownCodes:Activity,A9/);
    expect(db.find(RiskProfileRisk, { versionId: draftId }).length).toBe(1);
  });

  it("burns no code when validation fails", async () => {
    const versionId = freshDraft();
    seedActivity(versionId, "A1");

    await expect(
      service.createRisk(
        {
          templateId: TEMPLATE_ID,
          description: "x",
          activityCode: "A1",
          sesStandards: [SesStandard.S5_DISPLACEMENT],
          measureCodes: ["M99"],
        },
        dnaAdmin
      )
    ).rejects.toThrow(/unknownCodes/);

    // Codes are a monotonic high-water mark, so a gap would be permanent and visible in
    // the published template. Validation therefore runs before the code is allocated.
    expect(row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).nextRiskSeq).toBe(0);
  });
});

// ----------------------------------------------------------------- update

describe("update", () => {
  it("rewrites the description and stamps the version that revised it", async () => {
    const draftId = await openDraft();
    const target = row(RiskProfileMeasure, { versionId: draftId, code: "M01" });

    const res = await service.updateMeasure(
      { id: target.id, description: "Revised wording" },
      dnaAdmin
    );

    expect(res.data).toMatchObject({
      code: "M01",
      description: "Revised wording",
      revisedInVersion: 2,
    });
    // The published V1 is untouched, which is the whole point of copy-on-draft.
    expect(row(RiskProfileMeasure, { versionId: V1, code: "M01" }).description).toBe(
      "measure M01"
    );
  });

  it("rewrites an activity's name and description independently of each other", async () => {
    const draftId = await openDraft();
    const target = row(RiskProfileActivity, { versionId: draftId, code: "A1" });

    const res = await service.updateActivity(
      { id: target.id, name: "  Site preparation  ", description: "activity A1" },
      dnaAdmin
    );

    expect(res.data).toMatchObject({
      code: "A1",
      name: "Site preparation",
      description: "activity A1",
      revisedInVersion: 2,
    });
    expect(row(RiskProfileActivity, { versionId: V1, code: "A1" }).name).toBe(
      "activity A1 name"
    );
  });

  it("refuses a row that belongs to a published version", async () => {
    const draftId = await openDraft();
    const published = row(RiskProfileMeasure, { versionId: V1, code: "M01" });

    // The client can only name a row id, and this id is in V1, not the draft. That check
    // is what makes "published versions cannot be edited" structural.
    await expect(
      service.updateMeasure({ id: published.id, description: "tampered" }, dnaAdmin)
    ).rejects.toThrow(/notDraftVersion/);
    expect(row(RiskProfileMeasure, { versionId: V1, code: "M01" }).description).toBe(
      "measure M01"
    );
    expect(draftId).toBeDefined();
  });

  it("refuses an id that does not exist", async () => {
    await openDraft();
    await expect(
      service.updateActivity({ id: "nope", name: "x", description: "x" }, dnaAdmin)
    ).rejects.toThrow(/itemNotFound:Activity,nope/);
  });

  it("leaves a risk's links alone when the code lists are omitted", async () => {
    const draftId = await openDraft();
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });

    await service.updateRisk(
      {
        id: risk.id,
        description: "reworded",
        activityCode: "A1",
        sesStandards: [SesStandard.S5_DISPLACEMENT],
      },
      dnaAdmin
    );

    expect(linkedMeasures(draftId, "R01")).toEqual(["M01"]);
    expect(linkedIndicators(draftId, "R01")).toEqual(["SES1"]);
  });

  it("clears a risk's links when an empty list is sent", async () => {
    const draftId = await openDraft();
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });

    await service.updateRisk(
      {
        id: risk.id,
        description: "reworded",
        activityCode: "A1",
        sesStandards: [SesStandard.S5_DISPLACEMENT],
        measureCodes: [],
      },
      dnaAdmin
    );

    expect(linkedMeasures(draftId, "R01")).toEqual([]);
    // The indicator list was omitted, so it survives.
    expect(linkedIndicators(draftId, "R01")).toEqual(["SES1"]);
  });

  it("replaces a risk's measure links wholesale", async () => {
    const draftId = await openDraft();
    seedMeasure(draftId, "M02");
    seedMeasure(draftId, "M03");
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });

    await service.updateRisk(
      {
        id: risk.id,
        description: "risk R01",
        activityCode: "A1",
        sesStandards: [SesStandard.S5_DISPLACEMENT],
        measureCodes: ["M03", "M02"],
      },
      dnaAdmin
    );

    expect(linkedMeasures(draftId, "R01")).toEqual(["M02", "M03"]);
    expect(db.find(RiskProfileRiskMeasureLink, { versionId: draftId }).length).toBe(2);
  });

  it("rejects the whole update when a referenced code is bad, links included", async () => {
    const draftId = await openDraft();
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });

    await expect(
      service.updateRisk(
        {
          id: risk.id,
          description: "reworded",
          activityCode: "A1",
          sesStandards: [SesStandard.S5_DISPLACEMENT],
          measureCodes: ["M01", "M99"],
        },
        dnaAdmin
      )
    ).rejects.toThrow(/unknownCodes:Measure,M99/);
    expect(linkedMeasures(draftId, "R01")).toEqual(["M01"]);
  });

  it("keeps a link to an archived measure or indicator when the risk is edited", async () => {
    const draftId = await openDraft();
    row(RiskProfileMeasure, { versionId: draftId, code: "M01" }).status =
      RiskProfileItemStatus.ARCHIVED;
    row(RiskProfileIndicator, { versionId: draftId, code: "SES1" }).status =
      RiskProfileItemStatus.ARCHIVED;
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });

    await service.updateRisk(
      {
        id: risk.id,
        description: "reworded",
        activityCode: "A1",
        sesStandards: [SesStandard.S5_DISPLACEMENT],
        measureCodes: ["M01"],
        indicatorCodes: ["SES1"],
      },
      dnaAdmin
    );

    expect(linkedMeasures(draftId, "R01")).toEqual(["M01"]);
    expect(linkedIndicators(draftId, "R01")).toEqual(["SES1"]);
  });

  it("links a measure to risks from the measure's own dialog", async () => {
    const draftId = await openDraft();
    seedRisk(draftId, "R02", "A1");
    const measure = row(RiskProfileMeasure, { versionId: draftId, code: "M01" });

    // M01 starts on R01; the edit moves it to R02 only.
    await service.updateMeasure(
      { id: measure.id, description: "measure M01", riskCodes: ["R02"] },
      dnaAdmin
    );

    expect(linkedMeasures(draftId, "R01")).toEqual([]);
    expect(linkedMeasures(draftId, "R02")).toEqual(["M01"]);
  });

  it("leaves a measure's links alone when riskCodes is omitted", async () => {
    const draftId = await openDraft();
    const measure = row(RiskProfileMeasure, { versionId: draftId, code: "M01" });

    await service.updateMeasure({ id: measure.id, description: "reworded" }, dnaAdmin);

    expect(linkedMeasures(draftId, "R01")).toEqual(["M01"]);
  });

  it("suggests an indicator for a risk, appended after the ones already there", async () => {
    const draftId = await openDraft();
    seedIndicator(draftId, "SES2");
    const indicator = row(RiskProfileIndicator, { versionId: draftId, code: "SES2" });

    await service.updateIndicator(
      {
        id: indicator.id,
        description: indicator.description,
        unit: indicator.unit,
        type: indicator.type,
        criteria: indicator.criteria,
        riskCodes: ["R01"],
      },
      dnaAdmin
    );

    expect(linkedIndicators(draftId, "R01")).toEqual(["SES1", "SES2"]);
  });

  it("links the risks chosen when a measure is created, and refuses an unknown one", async () => {
    const draftId = await openDraft();

    const created = await service.createMeasure(
      { templateId: TEMPLATE_ID, description: "new measure", riskCodes: ["R01"] },
      dnaAdmin
    );
    expect(linkedMeasures(draftId, "R01")).toContain(created.data.code);

    await expect(
      service.createMeasure(
        { templateId: TEMPLATE_ID, description: "other", riskCodes: ["R99"] },
        dnaAdmin
      )
    ).rejects.toThrow(/unknownCodes:Risk,R99/);
  });

  it("still refuses to newly link an archived measure", async () => {
    const draftId = await openDraft();
    seedMeasure(draftId, "M02", { status: RiskProfileItemStatus.ARCHIVED });
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });

    await expect(
      service.updateRisk(
        {
          id: risk.id,
          description: "reworded",
          activityCode: "A1",
          sesStandards: [SesStandard.S5_DISPLACEMENT],
          measureCodes: ["M01", "M02"],
        },
        dnaAdmin
      )
    ).rejects.toThrow(/unknownCodes:Measure,M02/);
  });
});

// ----------------------------------------------------------------- archive

describe("archive", () => {
  it("records the reason, the actor and the time", async () => {
    const draftId = await openDraft();
    const target = row(RiskProfileMeasure, { versionId: draftId, code: "M01" });

    const res = await service.archive(
      { id: target.id, kind: "measure", reason: "  superseded by M04  " },
      dnaAdmin
    );

    expect(res.data).toMatchObject({
      status: RiskProfileItemStatus.ARCHIVED,
      archiveReason: "superseded by M04",
      archivedBy: "registry admin",
      revisedInVersion: 2,
    });
    expect(res.data.archivedTime).toBeGreaterThan(0);
  });

  it("requires a reason", async () => {
    const draftId = await openDraft();
    const target = row(RiskProfileMeasure, { versionId: draftId, code: "M01" });

    await expect(
      service.archive({ id: target.id, kind: "measure", reason: "   " }, dnaAdmin)
    ).rejects.toThrow(/archiveReasonRequired/);
  });

  it("refuses to archive the same item twice", async () => {
    const draftId = await openDraft();
    const target = row(RiskProfileMeasure, { versionId: draftId, code: "M01" });
    await service.archive({ id: target.id, kind: "measure", reason: "r" }, dnaAdmin);

    await expect(
      service.archive({ id: target.id, kind: "measure", reason: "r" }, dnaAdmin)
    ).rejects.toThrow(/alreadyArchived:Measure,M01/);
  });

  it("keeps a measure's link rows, so the risk still shows it and undo is clean", async () => {
    const draftId = await openDraft();
    const target = row(RiskProfileMeasure, { versionId: draftId, code: "M01" });

    await service.archive({ id: target.id, kind: "measure", reason: "obsolete" }, dnaAdmin);

    // Deliberate: the risk keeps showing an archived chip, un-archiving restores the
    // relationship exactly, and the project-facing reads filter archived targets instead.
    expect(linkedMeasures(draftId, "R01")).toEqual(["M01"]);
  });

  it("blocks archiving an activity that still has active risks, naming them", async () => {
    const draftId = await openDraft();
    seedRisk(draftId, "R02", "A1");
    const activity = row(RiskProfileActivity, { versionId: draftId, code: "A1" });

    // A silent cascade here is a bug nobody notices until publish.
    await expect(
      service.archive({ id: activity.id, kind: "activity", reason: "merged" }, dnaAdmin)
    ).rejects.toThrow(/activityHasRisks:A1,R01, R02/);
    expect(row(RiskProfileActivity, { versionId: draftId, code: "A1" }).status).toBe(
      RiskProfileItemStatus.ACTIVE
    );
  });

  it("allows archiving the last risk on an activity, then the activity itself", async () => {
    const draftId = await openDraft();
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });
    const activity = row(RiskProfileActivity, { versionId: draftId, code: "A1" });

    // Refusing the first of these would deadlock: the activity cannot be archived while a
    // risk on it is active, so the pair would be impossible to retire. The transient
    // "activity with no risks" state surfaces as a publish warning instead.
    await service.archive({ id: risk.id, kind: "risk", reason: "folded in" }, dnaAdmin);
    await service.archive(
      { id: activity.id, kind: "activity", reason: "no longer carried out" },
      dnaAdmin
    );

    expect(row(RiskProfileActivity, { versionId: draftId, code: "A1" }).status).toBe(
      RiskProfileItemStatus.ARCHIVED
    );
  });

  it("ignores risks on the same activity code in a different version", async () => {
    const draftId = await openDraft();
    const draftRisk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });
    await service.archive({ id: draftRisk.id, kind: "risk", reason: "r" }, dnaAdmin);
    const activity = row(RiskProfileActivity, { versionId: draftId, code: "A1" });

    // V1 still has an active R01 on A1; it must not block an archive in the draft.
    expect(row(RiskProfileRisk, { versionId: V1, code: "R01" }).status).toBe(
      RiskProfileItemStatus.ACTIVE
    );
    await expect(
      service.archive({ id: activity.id, kind: "activity", reason: "r" }, dnaAdmin)
    ).resolves.toBeDefined();
  });

  it("refuses to archive a row in a published version", async () => {
    await openDraft();
    const published = row(RiskProfileMeasure, { versionId: V1, code: "M01" });

    await expect(
      service.archive({ id: published.id, kind: "measure", reason: "r" }, dnaAdmin)
    ).rejects.toThrow(/notDraftVersion/);
  });
});

describe("unarchive", () => {
  it("clears every archive field and restores the item", async () => {
    const draftId = await openDraft();
    const target = row(RiskProfileMeasure, { versionId: draftId, code: "M01" });
    await service.archive({ id: target.id, kind: "measure", reason: "r" }, dnaAdmin);

    const res = await service.unarchive({ id: target.id, kind: "measure" }, dnaAdmin);

    expect(res.data).toMatchObject({
      status: RiskProfileItemStatus.ACTIVE,
      archiveReason: null,
      archivedBy: null,
      archivedTime: null,
    });
    // Its links were never deleted, so the relationship comes back intact.
    expect(linkedMeasures(draftId, "R01")).toEqual(["M01"]);
  });

  it("refuses an item that is not archived", async () => {
    const draftId = await openDraft();
    const target = row(RiskProfileMeasure, { versionId: draftId, code: "M01" });
    await expect(
      service.unarchive({ id: target.id, kind: "measure" }, dnaAdmin)
    ).rejects.toThrow(/notArchived:Measure,M01/);
  });

  it("refuses to restore a risk whose activity has since been archived", async () => {
    const draftId = await openDraft();
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });
    const activity = row(RiskProfileActivity, { versionId: draftId, code: "A1" });
    await service.archive({ id: risk.id, kind: "risk", reason: "r" }, dnaAdmin);
    await service.archive({ id: activity.id, kind: "activity", reason: "r" }, dnaAdmin);

    // Restoring it would produce a risk pointing at an archived activity - the one state
    // create and update both refuse to produce.
    await expect(
      service.unarchive({ id: risk.id, kind: "risk" }, dnaAdmin)
    ).rejects.toThrow(/unknownCodes:Activity,A1/);
  });
});

// ----------------------------------------------------------------- indicator order

describe("setIndicatorOrder", () => {
  it("rewrites the whole list, in the order given", async () => {
    const draftId = await openDraft();
    ["SES2", "SES3"].forEach((c) => seedIndicator(draftId, c));
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });

    const res = await service.setIndicatorOrder(
      { riskId: risk.id, indicatorCodes: ["SES3", "SES1", "SES2"] },
      dnaAdmin
    );

    expect(res.data.indicatorCodes).toEqual(["SES3", "SES1", "SES2"]);
    expect(linkedIndicators(draftId, "R01")).toEqual(["SES3", "SES1", "SES2"]);
  });

  it("is idempotent, so the drag control can submit as often as it likes", async () => {
    const draftId = await openDraft();
    seedIndicator(draftId, "SES2");
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });

    for (let i = 0; i < 3; i += 1) {
      await service.setIndicatorOrder(
        { riskId: risk.id, indicatorCodes: ["SES2", "SES1"] },
        dnaAdmin
      );
    }

    // A per-row sortOrder patch would race and leave gaps; a full replace cannot.
    expect(linkedIndicators(draftId, "R01")).toEqual(["SES2", "SES1"]);
    expect(db.find(RiskProfileRiskIndicatorLink, { versionId: draftId }).length).toBe(2);
  });

  it("clears the list when sent an empty one", async () => {
    const draftId = await openDraft();
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });

    await service.setIndicatorOrder({ riskId: risk.id, indicatorCodes: [] }, dnaAdmin);

    expect(linkedIndicators(draftId, "R01")).toEqual([]);
  });

  it("refuses an unknown or archived indicator code and changes nothing", async () => {
    const draftId = await openDraft();
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });

    await expect(
      service.setIndicatorOrder(
        { riskId: risk.id, indicatorCodes: ["SES1", "SES9"] },
        dnaAdmin
      )
    ).rejects.toThrow(/unknownCodes:Indicator,SES9/);
    expect(linkedIndicators(draftId, "R01")).toEqual(["SES1"]);
  });

  it("refuses a risk in a published version", async () => {
    await openDraft();
    const published = row(RiskProfileRisk, { versionId: V1, code: "R01" });
    await expect(
      service.setIndicatorOrder(
        { riskId: published.id, indicatorCodes: ["SES1"] },
        dnaAdmin
      )
    ).rejects.toThrow(/notDraftVersion/);
  });
});

// ----------------------------------------------------------------- reads

describe("get", () => {
  it("returns a risk with its measure and indicator codes, indicators in order", async () => {
    const draftId = await openDraft();
    seedIndicator(draftId, "SES2");
    seedMeasure(draftId, "M02");
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });
    await service.setIndicatorOrder(
      { riskId: risk.id, indicatorCodes: ["SES2", "SES1"] },
      dnaAdmin
    );
    await service.updateRisk(
      {
        id: risk.id,
        description: "risk R01",
        activityCode: "A1",
        sesStandards: [SesStandard.S5_DISPLACEMENT],
        measureCodes: ["M02", "M01"],
      },
      dnaAdmin
    );

    const res = await service.get("risk", risk.id);

    expect(res.data.measureCodes).toEqual(["M01", "M02"]);
    expect(res.data.indicatorCodes).toEqual(["SES2", "SES1"]);
  });

  it("refuses an id that does not exist", async () => {
    await expect(service.get("measure", "nope")).rejects.toThrow(
      /itemNotFound:Measure,nope/
    );
  });
});

describe("getOptions", () => {
  it("offers only active items of the version asked for", async () => {
    const draftId = await openDraft();
    seedActivity(draftId, "A2");
    seedMeasure(draftId, "M02", { status: RiskProfileItemStatus.ARCHIVED });
    seedIndicator(V1, "SES9");

    const res = await service.getOptions(draftId);

    expect(res.data.activities.map((a: any) => a.code)).toEqual(["A1", "A2"]);
    // An archived item must never be offered as a NEW reference, even though existing
    // references to it survive.
    expect(res.data.measures.map((m: any) => m.code)).toEqual(["M01"]);
    // SES9 belongs to V1, not this draft.
    expect(res.data.indicators.map((i: any) => i.code)).toEqual(["SES1"]);
    expect(res.data.risks[0]).toMatchObject({ code: "R01", activityCode: "A1" });
  });

  it("carries the fields each picker needs", async () => {
    const draftId = await openDraft();
    const res = await service.getOptions(draftId);
    expect(res.data.indicators[0]).toMatchObject({
      code: "SES1",
      unit: RiskIndicatorUnit.PERCENTAGE,
      target: "100%",
    });
    // The activity pickers label an option with its name, so the projection has to carry
    // one - without it every option reads "A1 · undefined".
    expect(res.data.activities[0]).toMatchObject({
      code: "A1",
      name: "activity A1 name",
    });
  });
});

// ----------------------------------------------------------------- draft isolation

describe("draft isolation", () => {
  it("leaves the published version completely untouched across a full editing session", async () => {
    const draftId = await openDraft();
    const publishedBefore = {
      activities: db.find(RiskProfileActivity, { versionId: V1 }).map((r) => ({ ...r })),
      risks: db.find(RiskProfileRisk, { versionId: V1 }).map((r) => ({ ...r })),
      measures: db.find(RiskProfileMeasure, { versionId: V1 }).map((r) => ({ ...r })),
      indicators: db.find(RiskProfileIndicator, { versionId: V1 }).map((r) => ({ ...r })),
      measureLinks: db
        .find(RiskProfileRiskMeasureLink, { versionId: V1 })
        .map((r) => ({ ...r })),
      indicatorLinks: db
        .find(RiskProfileRiskIndicatorLink, { versionId: V1 })
        .map((r) => ({ ...r })),
    };

    // Add, edit, archive, relink, reorder - everything the editor can do in one draft.
    await service.createActivity(
      { templateId: TEMPLATE_ID, name: "A2", description: "A2" },
      dnaAdmin
    );
    await service.createMeasure({ templateId: TEMPLATE_ID, description: "M02" }, dnaAdmin);
    await service.createIndicator(
      {
        templateId: TEMPLATE_ID,
        description: "SES2",
        unit: RiskIndicatorUnit.COUNT,
        ...DEFAULT_RUBRIC,
      },
      dnaAdmin
    );
    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });
    await service.updateRisk(
      {
        id: risk.id,
        description: "reworded",
        activityCode: "A1",
        sesStandards: [SesStandard.S6_INDIGENOUS_PEOPLES],
        measureCodes: [],
        indicatorCodes: ["SES2", "SES1"],
      },
      dnaAdmin
    );
    const measure = row(RiskProfileMeasure, { versionId: draftId, code: "M01" });
    await service.archive({ id: measure.id, kind: "measure", reason: "obsolete" }, dnaAdmin);

    expect(db.find(RiskProfileActivity, { versionId: V1 })).toEqual(
      publishedBefore.activities
    );
    expect(db.find(RiskProfileRisk, { versionId: V1 })).toEqual(publishedBefore.risks);
    expect(db.find(RiskProfileMeasure, { versionId: V1 })).toEqual(
      publishedBefore.measures
    );
    expect(db.find(RiskProfileIndicator, { versionId: V1 })).toEqual(
      publishedBefore.indicators
    );
    expect(db.find(RiskProfileRiskMeasureLink, { versionId: V1 })).toEqual(
      publishedBefore.measureLinks
    );
    expect(db.find(RiskProfileRiskIndicatorLink, { versionId: V1 })).toEqual(
      publishedBefore.indicatorLinks
    );
  });

  it("keeps per-template codes advancing across versions, never restarting", async () => {
    const draftId = await openDraft();

    const second = await service.createMeasure(
      { templateId: TEMPLATE_ID, description: "M02" },
      dnaAdmin
    );

    // V1 already used M01, and the clone copied it across without touching the counter,
    // so the draft's new measure must be M02 rather than a second M01.
    expect(second.data.code).toBe("M02");
    expect(db.find(RiskProfileMeasure, { versionId: draftId }).map((m) => m.code).sort()).toEqual(
      ["M01", "M02"]
    );
    expect(V2).toBeDefined();
  });
});
