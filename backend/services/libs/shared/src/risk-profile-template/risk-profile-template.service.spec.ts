import { HttpStatus } from "@nestjs/common";

import { RiskProfileTemplateService } from "./risk-profile-template.service";
import { RiskProfileTemplate } from "../entities/risk.profile.template.entity";
import { RiskProfileTemplateVersion } from "../entities/risk.profile.template.version.entity";
import { RiskProfileActivity } from "../entities/risk.profile.activity.entity";
import { RiskProfileRisk } from "../entities/risk.profile.risk.entity";
import { RiskProfileMeasure } from "../entities/risk.profile.measure.entity";
import { RiskProfileIndicator } from "../entities/risk.profile.indicator.entity";
import { RiskProfileRiskMeasureLink } from "../entities/risk.profile.risk.measure.link.entity";
import { RiskProfileRiskIndicatorLink } from "../entities/risk.profile.risk.indicator.link.entity";
import { RiskProfileReviewQueueEntry } from "../entities/risk.profile.review.queue.entry.entity";

import {
  RiskProfileItemStatus,
  RiskProfileItemType,
  RiskProfileReviewStatus,
  RiskProfileVersionStatus,
} from "../enum/risk.profile.enum";
import { ProjectSectorEnum } from "../enum/project.sector.enum";
import { SesStandard } from "../enum/ses.standard.enum";
import { RiskIndicatorType, RiskIndicatorUnit } from "../enum/risk.indicator.enum";
import { CompanyRole } from "../enum/company.role.enum";
import { Role } from "../casl/role.enum";
import {
  db,
  ledger,
  resetDb,
  dnaAdmin,
  dnaViewOnly,
  developerAdmin,
  helperService,
  row,
  seedActivity,
  seedIndicator,
  seedIndicatorLink,
  seedMeasure,
  seedMeasureLink,
  seedPublishableV1,
  seedRisk,
  seedTemplate,
  seedVersion,
  TEMPLATE_ID,
  V1,
  V2,
} from "./risk-profile-fake-db";

// The behaviour protected here is about ROWS, not about which methods got called: which
// rows a clone produces, which rows a diff notices, which rows publish leaves alone. So
// these tests run the real service against FakeDb, an in-memory stand-in for
// EntityManager, rather than against call-counting mocks.
//
// The invariant that justifies most of this file: cloneVersion must copy EVERY versioned
// table. Copy-on-draft-create concentrates the whole versioning bug surface into that one
// function, so a table missing from its list is the single way the model breaks -
// silently, and only for content added after the omission. Hence the row-count parity
// assertions and the explicit "all six tables" count.


const openDraft = async (): Promise<string> =>
  (await service.createDraft(TEMPLATE_ID, dnaAdmin)).data.versionId;

let service: RiskProfileTemplateService;

beforeEach(() => {
  resetDb();
  service = new RiskProfileTemplateService(
    db.repo(RiskProfileTemplate),
    db.repo(RiskProfileTemplateVersion),
    db.repo(null),
    helperService,
    ledger as any
  );
});

// ----------------------------------------------------------------- permissions

describe("assertCanManage", () => {
  it("admits a government Root or Admin", () => {
    expect(() => service.assertCanManage(dnaAdmin)).not.toThrow();
    expect(() =>
      service.assertCanManage({ ...dnaAdmin, role: Role.Root })
    ).not.toThrow();
  });

  it("refuses a government ViewOnly and any non-government company role", () => {
    expect(() => service.assertCanManage(dnaViewOnly)).toThrow(/noManagePermission/);
    expect(() => service.assertCanManage(developerAdmin)).toThrow(/noManagePermission/);
  });
});

// ----------------------------------------------------------------- the clone

describe("cloneVersion", () => {
  it("copies every versioned table, with per-table row-count parity", async () => {
    seedTemplate();
    seedVersion(V1, 1, RiskProfileVersionStatus.ACTIVE);

    // Deliberately different counts per table, so a cross-wired copy cannot pass.
    ["A1", "A2"].forEach((c) => seedActivity(V1, c));
    ["R01", "R02", "R03"].forEach((c) => seedRisk(V1, c, "A1"));
    ["M01", "M02", "M03", "M04"].forEach((c) => seedMeasure(V1, c));
    ["SES1", "SES2", "SES3", "SES4", "SES5"].forEach((c) => seedIndicator(V1, c));
    seedMeasureLink(V1, "R01", "M01");
    seedMeasureLink(V1, "R02", "M02");
    seedIndicatorLink(V1, "R01", "SES1", 0);
    seedIndicatorLink(V1, "R01", "SES2", 1);
    seedIndicatorLink(V1, "R02", "SES3", 0);

    const copied = await service.cloneVersion(db.manager, V1, V2);

    // Every versioned table was visited. If a table is added to the schema later and
    // forgotten in VERSIONED_TABLES, this is the assertion that fails.
    expect(Object.keys(copied).length).toBe(6);
    expect(copied).toEqual({
      RiskProfileActivity: 2,
      RiskProfileRisk: 3,
      RiskProfileMeasure: 4,
      RiskProfileIndicator: 5,
      RiskProfileRiskMeasureLink: 2,
      RiskProfileRiskIndicatorLink: 3,
    });

    const expected: [any, number][] = [
      [RiskProfileActivity, 2],
      [RiskProfileRisk, 3],
      [RiskProfileMeasure, 4],
      [RiskProfileIndicator, 5],
      [RiskProfileRiskMeasureLink, 2],
      [RiskProfileRiskIndicatorLink, 3],
    ];
    for (const [entity, count] of expected) {
      expect(db.find(entity, { versionId: V1 }).length).toBe(count);
      expect(db.find(entity, { versionId: V2 }).length).toBe(count);
    }
  });

  it("keeps codes and link references intact and gives the copies fresh ids", async () => {
    seedPublishableV1();

    await service.cloneVersion(db.manager, V1, V2);

    const original = row(RiskProfileRisk, { versionId: V1, code: "R01" });
    const copy = row(RiskProfileRisk, { versionId: V2, code: "R01" });
    expect(copy.id).not.toBe(original.id);
    expect(copy.description).toBe(original.description);
    expect(copy.activityCode).toBe("A1");

    // cloneVersion copies whole rows rather than a column list, so an activity's name
    // rides along with no change to it - this asserts that stays true.
    const activityCopy = row(RiskProfileActivity, { versionId: V2, code: "A1" });
    expect(activityCopy.name).toBe(
      row(RiskProfileActivity, { versionId: V1, code: "A1" }).name
    );

    // Links reference items by code, which is why the clone needs no old-id to new-id
    // remapping across four tables.
    expect(row(RiskProfileRiskMeasureLink, { versionId: V2 })).toMatchObject({
      riskCode: "R01",
      measureCode: "M01",
    });
    expect(row(RiskProfileRiskIndicatorLink, { versionId: V2 })).toMatchObject({
      riskCode: "R01",
      indicatorCode: "SES1",
      sortOrder: 0,
    });
  });

  it("writes nothing when the source version is empty", async () => {
    seedTemplate();
    const copied = await service.cloneVersion(db.manager, V1, V2);
    expect(Object.keys(copied).length).toBe(6);
    expect(Object.values(copied).every((n) => n === 0)).toBe(true);
    expect(db.find(RiskProfileActivity).length).toBe(0);
  });
});

// ----------------------------------------------------------------- code generation

describe("nextCode", () => {
  it("formats each kind as designed and advances the template's high-water mark", async () => {
    seedTemplate();

    expect(
      await service.nextCode(db.manager, TEMPLATE_ID, RiskProfileItemType.ACTIVITY)
    ).toEqual({ code: "A1", codeSeq: 1 });
    expect(
      await service.nextCode(db.manager, TEMPLATE_ID, RiskProfileItemType.RISK)
    ).toEqual({ code: "R01", codeSeq: 1 });
    expect(
      await service.nextCode(db.manager, TEMPLATE_ID, RiskProfileItemType.MEASURE)
    ).toEqual({ code: "M01", codeSeq: 1 });
    expect(
      await service.nextCode(db.manager, TEMPLATE_ID, RiskProfileItemType.INDICATOR)
    ).toEqual({ code: "SES1", codeSeq: 1 });

    expect(row(RiskProfileTemplate, { templateId: TEMPLATE_ID })).toMatchObject({
      nextActivitySeq: 1,
      nextRiskSeq: 1,
      nextMeasureSeq: 1,
      nextIndicatorSeq: 1,
    });
  });

  it("numbers every kind per template, indicators included", async () => {
    // All four counters live on the template row, so each sector numbers its own items
    // from one. Two templates holding an SES1 each is expected, not a collision: a code
    // only ever identifies an item together with the version it belongs to.
    const OTHER_TEMPLATE_ID = "tpl-energy";
    seedTemplate();
    seedTemplate({ templateId: OTHER_TEMPLATE_ID, sector: ProjectSectorEnum.ENERGY });

    expect(
      await service.nextCode(db.manager, TEMPLATE_ID, RiskProfileItemType.INDICATOR)
    ).toEqual({ code: "SES1", codeSeq: 1 });
    // The other template is unaffected by what this one allocated.
    expect(
      await service.nextCode(db.manager, OTHER_TEMPLATE_ID, RiskProfileItemType.INDICATOR)
    ).toEqual({ code: "SES1", codeSeq: 1 });
    expect(
      await service.nextCode(db.manager, TEMPLATE_ID, RiskProfileItemType.INDICATOR)
    ).toEqual({ code: "SES2", codeSeq: 2 });
  });

  it("two-pads risk and measure codes past nine", async () => {
    seedTemplate({ nextRiskSeq: 9, nextMeasureSeq: 11 });
    expect(
      (await service.nextCode(db.manager, TEMPLATE_ID, RiskProfileItemType.RISK)).code
    ).toBe("R10");
    expect(
      (await service.nextCode(db.manager, TEMPLATE_ID, RiskProfileItemType.MEASURE)).code
    ).toBe("M12");
  });

  it("never reuses a code after the item holding it is archived", async () => {
    seedTemplate();
    const first = await service.nextCode(
      db.manager,
      TEMPLATE_ID,
      RiskProfileItemType.RISK
    );
    seedRisk(V1, first.code, "A1", { status: RiskProfileItemStatus.ARCHIVED });

    // The counter is a high-water mark, not a count of live rows, so R01 stays retired
    // and a published version's R01 always means the same risk.
    const second = await service.nextCode(
      db.manager,
      TEMPLATE_ID,
      RiskProfileItemType.RISK
    );
    expect(second.code).toBe("R02");
  });

  it("counts per template, so two sectors never share a sequence", async () => {
    seedTemplate();
    db.rows(RiskProfileTemplate).push({
      templateId: "tpl-energy",
      sector: ProjectSectorEnum.ENERGY,
      nextActivitySeq: 0,
      nextRiskSeq: 0,
      nextMeasureSeq: 0,
      nextIndicatorSeq: 0,
    });

    await service.nextCode(db.manager, TEMPLATE_ID, RiskProfileItemType.RISK);
    await service.nextCode(db.manager, TEMPLATE_ID, RiskProfileItemType.RISK);

    expect(
      (await service.nextCode(db.manager, "tpl-energy", RiskProfileItemType.RISK)).code
    ).toBe("R01");
  });

  it("rejects an unknown template instead of inventing a code", async () => {
    await expect(
      service.nextCode(db.manager, "nope", RiskProfileItemType.RISK)
    ).rejects.toThrow(/templateNotFound/);
  });
});

// ----------------------------------------------------------------- template creation

describe("create", () => {
  it("creates the template with an empty V1 draft and no active version", async () => {
    const res = await service.create({ sector: ProjectSectorEnum.AGRICULTURE }, dnaAdmin);

    expect(res.statusCode).toBe(HttpStatus.CREATED);
    expect(res.data.versionNumber).toBe(1);
    const template = row(RiskProfileTemplate);
    expect(template.activeVersionId).toBeUndefined();
    expect(template.draftVersionId).toBe(res.data.draftVersionId);
    expect(row(RiskProfileTemplateVersion).status).toBe(RiskProfileVersionStatus.DRAFT);
  });

  it("gives the new template the Other entries queued while its sector had none", async () => {
    const orphan = (entryId: string, sector: ProjectSectorEnum) =>
      db.rows(RiskProfileReviewQueueEntry).push({
        entryId,
        sector,
        templateId: null,
        status: RiskProfileReviewStatus.PENDING,
        submittedText: "typed",
      });
    orphan("e-agri", ProjectSectorEnum.AGRICULTURE);
    orphan("e-energy", ProjectSectorEnum.ENERGY);

    const res = await service.create({ sector: ProjectSectorEnum.AGRICULTURE }, dnaAdmin);

    expect(row(RiskProfileReviewQueueEntry, { entryId: "e-agri" }).templateId).toBe(
      res.data.templateId
    );
    // Another sector's orphan waits for its own template.
    expect(row(RiskProfileReviewQueueEntry, { entryId: "e-energy" }).templateId).toBeNull();
  });

  it("refuses a second template for the same sector", async () => {
    seedTemplate();
    await expect(
      service.create({ sector: ProjectSectorEnum.AGRICULTURE }, dnaAdmin)
    ).rejects.toThrow(/sectorAlreadyHasTemplate/);
  });

  it("refuses a caller without manage rights", async () => {
    await expect(
      service.create({ sector: ProjectSectorEnum.AGRICULTURE }, dnaViewOnly)
    ).rejects.toThrow(/noManagePermission/);
    expect(db.find(RiskProfileTemplate).length).toBe(0);
  });
});

// ----------------------------------------------------------------- draft lifecycle

describe("createDraft", () => {
  it("opens the next version number by copying the active one", async () => {
    seedPublishableV1();

    const res = await service.createDraft(TEMPLATE_ID, dnaAdmin);

    expect(res.data.versionNumber).toBe(2);
    expect(res.data.clonedFromVersionId).toBe(V1);
    expect(res.data.copied.RiskProfileRisk).toBe(1);
    const template = row(RiskProfileTemplate, { templateId: TEMPLATE_ID });
    expect(template.draftVersionId).toBe(res.data.versionId);
    expect(template.activeVersionId).toBe(V1);
    expect(db.find(RiskProfileRisk, { versionId: res.data.versionId }).length).toBe(1);
  });

  it("refuses when a draft is already open", async () => {
    seedPublishableV1();
    seedVersion(V2, 2, RiskProfileVersionStatus.DRAFT);
    row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).draftVersionId = V2;

    await expect(service.createDraft(TEMPLATE_ID, dnaAdmin)).rejects.toThrow(
      /draftAlreadyExists/
    );
    expect(db.find(RiskProfileTemplateVersion).length).toBe(2);
  });

  it("refuses when nothing has been published yet", async () => {
    seedTemplate({ activeVersionId: null, draftVersionId: null });
    await expect(service.createDraft(TEMPLATE_ID, dnaAdmin)).rejects.toThrow(
      /noActiveVersion/
    );
  });

  it("leaves the code counters alone, so codes stay stable across versions", async () => {
    seedPublishableV1();
    row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).nextRiskSeq = 7;

    await service.createDraft(TEMPLATE_ID, dnaAdmin);

    expect(row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).nextRiskSeq).toBe(7);
  });
});

describe("discardDraft", () => {
  it("deletes the draft's rows in every versioned table and clears the pointer", async () => {
    seedPublishableV1();
    seedVersion(V2, 2, RiskProfileVersionStatus.DRAFT);
    row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).draftVersionId = V2;
    await service.cloneVersion(db.manager, V1, V2);

    await service.discardDraft(TEMPLATE_ID, dnaAdmin);

    for (const entity of [
      RiskProfileActivity,
      RiskProfileRisk,
      RiskProfileMeasure,
      RiskProfileIndicator,
      RiskProfileRiskMeasureLink,
      RiskProfileRiskIndicatorLink,
    ]) {
      expect(db.find(entity, { versionId: V2 }).length).toBe(0);
      expect(db.find(entity, { versionId: V1 }).length).toBe(1);
    }
    expect(db.find(RiskProfileTemplateVersion, { versionId: V2 }).length).toBe(0);
    expect(
      row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).draftVersionId
    ).toBeNull();
  });

  it("refuses to discard a V1 draft, which would leave the sector with no template at all", async () => {
    seedTemplate({ activeVersionId: null, draftVersionId: V1 });
    seedVersion(V1, 1, RiskProfileVersionStatus.DRAFT);

    await expect(service.discardDraft(TEMPLATE_ID, dnaAdmin)).rejects.toThrow(
      /cannotDiscardOnlyVersion/
    );
  });

  it("refuses when no draft is open", async () => {
    seedPublishableV1();
    await expect(service.discardDraft(TEMPLATE_ID, dnaAdmin)).rejects.toThrow(/noDraft/);
  });

  it("frees the codes the discarded draft had taken", async () => {
    // V1 holds A1/R01/M01/SES1. The draft adds a second of each, then goes away: the
    // codes it took belong to nothing, so the next draft must be offered them again
    // rather than starting at A3/R03/M03/SES3.
    seedPublishableV1();
    const draftId = await openDraft();
    seedActivity(draftId, "A2");
    seedRisk(draftId, "R02", "A1");
    seedMeasure(draftId, "M02");
    seedIndicator(draftId, "SES2");
    Object.assign(row(RiskProfileTemplate, { templateId: TEMPLATE_ID }), {
      nextActivitySeq: 2,
      nextRiskSeq: 2,
      nextMeasureSeq: 2,
      nextIndicatorSeq: 2,
    });

    await service.discardDraft(TEMPLATE_ID, dnaAdmin);

    expect(row(RiskProfileTemplate, { templateId: TEMPLATE_ID })).toMatchObject({
      nextActivitySeq: 1,
      nextRiskSeq: 1,
      nextMeasureSeq: 1,
      nextIndicatorSeq: 1,
    });
    // And the next allocation really does hand the freed code back out.
    expect(
      await service.nextCode(db.manager, TEMPLATE_ID, RiskProfileItemType.ACTIVITY)
    ).toEqual({ code: "A2", codeSeq: 2 });
  });

  it("leaves the counters alone when the draft only archived things", async () => {
    // An archived item still exists in its version and still owns its code, so nothing
    // is freed here - the counters must not walk backwards over a live code.
    seedPublishableV1();
    seedActivity(V1, "A2");
    Object.assign(row(RiskProfileTemplate, { templateId: TEMPLATE_ID }), {
      nextActivitySeq: 2,
      nextIndicatorSeq: 1,
    });
    const draftId = await openDraft();
    row(RiskProfileActivity, { versionId: draftId, code: "A2" }).status =
      RiskProfileItemStatus.ARCHIVED;

    await service.discardDraft(TEMPLATE_ID, dnaAdmin);

    expect(
      row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).nextActivitySeq
    ).toBe(2);
  });

  it("returns review entries folded into the draft to the queue", async () => {
    seedPublishableV1();
    const draftId = await openDraft();
    db.rows(RiskProfileReviewQueueEntry).push({
      entryId: "entry-1",
      sector: ProjectSectorEnum.AGRICULTURE,
      templateId: TEMPLATE_ID,
      itemType: RiskProfileItemType.MEASURE,
      submittedText: "Fence the water point before the dry season",
      projectRefId: "CA0004-VU",
      submittedBy: "developer@example.test",
      submittedTime: 1,
      status: RiskProfileReviewStatus.ADDED,
      resultingItemCode: "M02",
      resultingVersionId: draftId,
      reviewNote: "folded in",
      reviewedBy: "dna@example.test",
      reviewedTime: 2,
    });

    await service.discardDraft(TEMPLATE_ID, dnaAdmin);

    expect(row(RiskProfileReviewQueueEntry, { entryId: "entry-1" })).toMatchObject({
      status: RiskProfileReviewStatus.PENDING,
      resultingItemCode: null,
      resultingVersionId: null,
      reviewedBy: null,
      // The developer's own words are never rewritten, whatever the registry decides.
      submittedText: "Fence the water point before the dry season",
    });
  });

  it("leaves review entries belonging to other versions untouched", async () => {
    seedPublishableV1();
    await openDraft();
    db.rows(RiskProfileReviewQueueEntry).push({
      entryId: "entry-v1",
      sector: ProjectSectorEnum.AGRICULTURE,
      templateId: TEMPLATE_ID,
      itemType: RiskProfileItemType.MEASURE,
      submittedText: "Already published through V1",
      projectRefId: "CA0004-VU",
      submittedBy: "developer@example.test",
      submittedTime: 1,
      status: RiskProfileReviewStatus.ADDED,
      resultingItemCode: "M01",
      resultingVersionId: V1,
    });

    await service.discardDraft(TEMPLATE_ID, dnaAdmin);

    expect(row(RiskProfileReviewQueueEntry, { entryId: "entry-v1" })).toMatchObject({
      status: RiskProfileReviewStatus.ADDED,
      resultingVersionId: V1,
    });
  });
});

// ----------------------------------------------------------------- diff

describe("computeDiff", () => {
  // Each case opens a real draft from the published V1 first, so the diff is asked the
  // question it is asked in production: what would a reader of the published template
  // notice if this draft went live?

  it("reports an untouched clone as empty", async () => {
    seedPublishableV1();
    const draftId = await openDraft();

    const diff = await service.computeDiff(draftId);

    expect(diff.isEmpty).toBe(true);
    expect(diff.added).toEqual([]);
    expect(diff.edited).toEqual([]);
    expect(diff.archived).toEqual([]);
    expect(diff.baseVersionNumber).toBe(1);
  });

  it("reports an added item, an edited item and an archived item", async () => {
    seedPublishableV1();
    seedRisk(V1, "R02", "A1");
    const draftId = await openDraft();

    seedMeasure(draftId, "M02");
    row(RiskProfileMeasure, { versionId: draftId, code: "M01" }).description =
      "revised measure text";
    Object.assign(row(RiskProfileRisk, { versionId: draftId, code: "R02" }), {
      status: RiskProfileItemStatus.ARCHIVED,
      archiveReason: "superseded by national guidance",
    });

    const diff = await service.computeDiff(draftId);

    expect(diff.isEmpty).toBe(false);
    expect(diff.summary).toMatchObject({
      measureAdded: 1,
      measureEdited: 1,
      riskArchived: 1,
    });
    expect(diff.added).toEqual([
      {
        itemType: RiskProfileItemType.MEASURE,
        code: "M02",
        description: "measure M02",
      },
    ]);
    expect(diff.edited[0]).toMatchObject({
      code: "M01",
      changedFields: ["description"],
    });
    expect(diff.archived[0]).toMatchObject({
      code: "R02",
      archiveReason: "superseded by national guidance",
    });
  });

  it("reports an activity renamed without its description touched", async () => {
    seedPublishableV1();
    const draftId = await openDraft();

    row(RiskProfileActivity, { versionId: draftId, code: "A1" }).name =
      "Site preparation";

    const diff = await service.computeDiff(draftId);

    // The guard this test exists for: name is the only activity field outside the shared
    // description comparison, so without its own branch in changedFields a rename reports
    // nothing, the preview looks empty and publish is refused.
    expect(diff.isEmpty).toBe(false);
    expect(diff.summary).toMatchObject({ activityEdited: 1 });
    expect(diff.edited[0]).toMatchObject({
      code: "A1",
      name: "Site preparation",
      changedFields: ["name"],
    });
  });

  it("counts an un-archived item as added, because that is what a reader sees", async () => {
    seedPublishableV1();
    seedMeasure(V1, "M02", { status: RiskProfileItemStatus.ARCHIVED });
    const draftId = await openDraft();

    row(RiskProfileMeasure, { versionId: draftId, code: "M02" }).status =
      RiskProfileItemStatus.ACTIVE;

    const diff = await service.computeDiff(draftId);

    expect(diff.summary.measureAdded).toBe(1);
    expect(diff.added.map((a) => a.code)).toEqual(["M02"]);
  });

  it("ignores an item added and then archived inside the same draft", async () => {
    seedPublishableV1();
    const draftId = await openDraft();

    seedMeasure(draftId, "M02", {
      status: RiskProfileItemStatus.ARCHIVED,
      archiveReason: "added by mistake",
    });

    const diff = await service.computeDiff(draftId);

    // Its net effect on the published template is nothing, so it belongs in neither list.
    expect(diff.added).toEqual([]);
    expect(diff.archived).toEqual([]);
    expect(diff.isEmpty).toBe(true);
  });

  it("notices a risk's activity, SES standards and measure set changing", async () => {
    seedPublishableV1();
    seedMeasure(V1, "M02");
    seedActivity(V1, "A2");
    seedRisk(V1, "R02", "A2");
    const draftId = await openDraft();

    const risk = row(RiskProfileRisk, { versionId: draftId, code: "R01" });
    risk.sesStandards = [SesStandard.S6_INDIGENOUS_PEOPLES];
    risk.activityCode = "A2";
    seedMeasureLink(draftId, "R01", "M02");

    const diff = await service.computeDiff(draftId);

    expect(diff.edited.length).toBe(1);
    expect(diff.edited[0].changedFields).toEqual([
      "activityCode",
      "sesStandards",
      "measureCodes",
    ]);
  });

  it("reads SES standards as a set, so reordering them is not an edit", async () => {
    seedPublishableV1();
    row(RiskProfileRisk, { versionId: V1, code: "R01" }).sesStandards = [
      SesStandard.S5_DISPLACEMENT,
      SesStandard.S6_INDIGENOUS_PEOPLES,
    ];
    const draftId = await openDraft();

    row(RiskProfileRisk, { versionId: draftId, code: "R01" }).sesStandards = [
      SesStandard.S6_INDIGENOUS_PEOPLES,
      SesStandard.S5_DISPLACEMENT,
    ];

    expect((await service.computeDiff(draftId)).isEmpty).toBe(true);
  });

  it("treats reordering a risk's indicators as an edit, since that order is meaningful", async () => {
    seedPublishableV1();
    seedIndicator(V1, "SES2");
    seedIndicatorLink(V1, "R01", "SES2", 1);
    const draftId = await openDraft();

    const links = db.find(RiskProfileRiskIndicatorLink, { versionId: draftId });
    links.find((l) => l.indicatorCode === "SES1").sortOrder = 1;
    links.find((l) => l.indicatorCode === "SES2").sortOrder = 0;

    const diff = await service.computeDiff(draftId);
    expect(diff.edited[0].changedFields).toEqual(["indicatorCodes"]);
  });

  it("notices an indicator's unit, target and means of verification changing", async () => {
    seedPublishableV1();
    const draftId = await openDraft();

    Object.assign(row(RiskProfileIndicator, { versionId: draftId, code: "SES1" }), {
      unit: RiskIndicatorUnit.COUNT,
      target: "Set by project",
      meansOfVerification: ["Field visit", "Grievance log"],
    });

    const diff = await service.computeDiff(draftId);
    expect(diff.edited[0].changedFields).toEqual([
      "unit",
      "target",
      "meansOfVerification",
    ]);
  });

  it("notices an indicator's rubric - type, criteria, sexDisaggregated, dataSourceHint - changing", async () => {
    seedPublishableV1();
    const draftId = await openDraft();

    Object.assign(row(RiskProfileIndicator, { versionId: draftId, code: "SES1" }), {
      type: RiskIndicatorType.PROGRESSIVE,
      criteria: { fail: "Not met", needsWork: "Partially met", pass: "Fully met" },
      sexDisaggregated: true,
      dataSourceHint: "Monitoring survey",
    });

    const diff = await service.computeDiff(draftId);
    expect(diff.edited[0].changedFields).toEqual([
      "type",
      "criteria",
      "sexDisaggregated",
      "dataSourceHint",
    ]);
  });

  it("treats a first version as all-added, with no base", async () => {
    seedTemplate({ activeVersionId: null, draftVersionId: V1 });
    seedVersion(V1, 1, RiskProfileVersionStatus.DRAFT);
    seedActivity(V1, "A1");
    seedRisk(V1, "R01", "A1");

    const diff = await service.computeDiff(V1);

    expect(diff.baseVersionId).toBeUndefined();
    expect(diff.summary).toMatchObject({ activityAdded: 1, riskAdded: 1 });
  });

  it("compares against an explicitly chosen base version", async () => {
    seedPublishableV1();
    const draftId = await openDraft();
    seedMeasure(draftId, "M02");

    // Diffed against itself, a version shows no change at all - which is the property the
    // version selector in the editor header relies on.
    const self = await service.computeDiff(draftId, draftId);
    expect(self.isEmpty).toBe(true);
    expect((await service.computeDiff(draftId, V1)).summary.measureAdded).toBe(1);
  });

  it("leaves the published version's rows untouched when the draft is edited", async () => {
    seedPublishableV1();
    const draftId = await openDraft();

    Object.assign(row(RiskProfileRisk, { versionId: draftId, code: "R01" }), {
      status: RiskProfileItemStatus.ARCHIVED,
      archiveReason: "no longer material",
    });
    row(RiskProfileMeasure, { versionId: draftId, code: "M01" }).description = "rewritten";

    // The whole point of copy-on-draft: V1 still reads exactly as it was published.
    const publishedRisk = row(RiskProfileRisk, { versionId: V1, code: "R01" });
    expect(publishedRisk.status).toBe(RiskProfileItemStatus.ACTIVE);
    expect(publishedRisk.archiveReason).toBeUndefined();
    expect(row(RiskProfileMeasure, { versionId: V1, code: "M01" }).description).toBe(
      "measure M01"
    );
  });
});

// ----------------------------------------------------------------- warnings

describe("publish warnings", () => {
  it("warns about an activity left with no active risks rather than blocking the archive", async () => {
    seedPublishableV1();
    seedActivity(V1, "A2");
    seedRisk(V1, "R02", "A2");
    const draftId = await openDraft();

    // Archiving the last risk on A2 is allowed by design: refusing it would deadlock,
    // because A2 itself cannot be archived while a risk on it is still active.
    Object.assign(row(RiskProfileRisk, { versionId: draftId, code: "R02" }), {
      status: RiskProfileItemStatus.ARCHIVED,
      archiveReason: "folded into R01",
    });

    const diff = await service.computeDiff(draftId);

    expect(diff.warnings).toContainEqual({
      code: "activityWithoutRisks",
      args: ["A2"],
    });
  });

  it("warns about a risk whose only measure has been archived, link row and all", async () => {
    seedPublishableV1();
    const draftId = await openDraft();

    // The link row deliberately survives the archive, so un-archiving restores the
    // relationship. Coverage must therefore be judged on the target's status, not on the
    // presence of a link.
    Object.assign(row(RiskProfileMeasure, { versionId: draftId, code: "M01" }), {
      status: RiskProfileItemStatus.ARCHIVED,
      archiveReason: "obsolete",
    });

    const diff = await service.computeDiff(draftId);

    expect(db.find(RiskProfileRiskMeasureLink, { versionId: draftId }).length).toBe(1);
    expect(diff.warnings).toContainEqual({ code: "riskWithoutMeasure", args: ["R01"] });
    expect(diff.warnings).not.toContainEqual({
      code: "riskWithoutIndicator",
      args: ["R01"],
    });
  });

  it("reports no warnings for a fully covered version", async () => {
    seedPublishableV1();
    const draftId = await openDraft();
    expect((await service.computeDiff(draftId)).warnings).toEqual([]);
  });
});

// ----------------------------------------------------------------- publish

describe("publish", () => {
  async function arrangeDraftWithOneChange(): Promise<string> {
    seedPublishableV1();
    const draftId = await openDraft();
    seedMeasure(draftId, "M02");
    return draftId;
  }

  it("supersedes the old version, activates the draft and moves both pointers", async () => {
    const draftId = await arrangeDraftWithOneChange();

    const res = await service.publish({ versionId: draftId }, dnaAdmin);

    expect(res.statusCode).toBe(HttpStatus.OK);
    expect(row(RiskProfileTemplateVersion, { versionId: V1 }).status).toBe(
      RiskProfileVersionStatus.SUPERSEDED
    );
    const published = row(RiskProfileTemplateVersion, { versionId: draftId });
    expect(published.status).toBe(RiskProfileVersionStatus.ACTIVE);
    expect(published.publishedBy).toBe("registry admin");
    expect(published.publishedTime).toBeGreaterThan(0);
    const template = row(RiskProfileTemplate, { templateId: TEMPLATE_ID });
    expect(template.activeVersionId).toBe(draftId);
    expect(template.draftVersionId).toBeNull();
  });

  it("rewrites no item rows, which is what keeps older versions readable", async () => {
    const draftId = await arrangeDraftWithOneChange();
    const before = db.find(RiskProfileRisk).map((r) => ({ ...r }));

    await service.publish({ versionId: draftId }, dnaAdmin);

    expect(db.find(RiskProfileRisk)).toEqual(before);
  });

  it("stores the release note from the request", async () => {
    const draftId = await arrangeDraftWithOneChange();
    await service.publish({ versionId: draftId, releaseNote: "added M02" }, dnaAdmin);
    expect(row(RiskProfileTemplateVersion, { versionId: draftId }).releaseNote).toBe(
      "added M02"
    );
  });

  it("refuses a version that is not a draft", async () => {
    seedPublishableV1();
    await expect(service.publish({ versionId: V1 }, dnaAdmin)).rejects.toThrow(
      /notDraftVersion/
    );
  });

  it("refuses a version with no active activity, then with no active risk", async () => {
    seedTemplate({ activeVersionId: null, draftVersionId: V1 });
    seedVersion(V1, 1, RiskProfileVersionStatus.DRAFT);

    await expect(service.publish({ versionId: V1 }, dnaAdmin)).rejects.toThrow(
      /publishNeedsActivity/
    );

    seedActivity(V1, "A1");
    await expect(service.publish({ versionId: V1 }, dnaAdmin)).rejects.toThrow(
      /publishNeedsRisk/
    );
  });

  it("counts only ACTIVE items towards those two requirements", async () => {
    seedTemplate({ activeVersionId: null, draftVersionId: V1 });
    seedVersion(V1, 1, RiskProfileVersionStatus.DRAFT);
    seedActivity(V1, "A1", { status: RiskProfileItemStatus.ARCHIVED });
    seedRisk(V1, "R01", "A1");

    await expect(service.publish({ versionId: V1 }, dnaAdmin)).rejects.toThrow(
      /publishNeedsActivity/
    );
  });

  it("refuses when an active risk carries no SES standard", async () => {
    seedTemplate({ activeVersionId: null, draftVersionId: V1 });
    seedVersion(V1, 1, RiskProfileVersionStatus.DRAFT);
    seedActivity(V1, "A1");
    seedRisk(V1, "R01", "A1", { sesStandards: [] });

    // Hard rule, unlike the coverage warnings: the SES standard is what makes a risk
    // classifiable at all.
    await expect(service.publish({ versionId: V1 }, dnaAdmin)).rejects.toThrow(
      /publishRiskNeedsStandard:R01/
    );
  });

  it("ignores an archived risk's missing SES standard", async () => {
    seedTemplate({ activeVersionId: null, draftVersionId: V1 });
    seedVersion(V1, 1, RiskProfileVersionStatus.DRAFT);
    seedActivity(V1, "A1");
    seedRisk(V1, "R01", "A1");
    seedRisk(V1, "R02", "A1", {
      sesStandards: [],
      status: RiskProfileItemStatus.ARCHIVED,
      archiveReason: "withdrawn",
    });

    await expect(service.publish({ versionId: V1 }, dnaAdmin)).resolves.toBeDefined();
  });

  it("refuses an empty diff, so an accidental publish cannot inflate the version number", async () => {
    seedPublishableV1();
    const draftId = await openDraft();

    await expect(service.publish({ versionId: draftId }, dnaAdmin)).rejects.toThrow(
      /nothingToPublish/
    );
    const template = row(RiskProfileTemplate, { templateId: TEMPLATE_ID });
    expect(template.activeVersionId).toBe(V1);
    expect(template.draftVersionId).toBe(draftId);
    expect(row(RiskProfileTemplateVersion, { versionId: V1 }).status).toBe(
      RiskProfileVersionStatus.ACTIVE
    );
  });

  it("publishes despite measure and indicator coverage warnings", async () => {
    seedTemplate({ activeVersionId: null, draftVersionId: V1 });
    seedVersion(V1, 1, RiskProfileVersionStatus.DRAFT);
    seedActivity(V1, "A1");
    seedRisk(V1, "R01", "A1");

    const res = await service.publish({ versionId: V1 }, dnaAdmin);

    // Coverage is advisory on purpose - blocking it would make incremental drafting
    // unworkable - but the warnings still travel with the result.
    expect(res.data.diff.warnings.map((w: any) => w.code)).toEqual([
      "riskWithoutMeasure",
      "riskWithoutIndicator",
    ]);
    expect(row(RiskProfileTemplateVersion, { versionId: V1 }).status).toBe(
      RiskProfileVersionStatus.ACTIVE
    );
  });

  it("refuses a caller without manage rights before touching anything", async () => {
    seedPublishableV1();
    await expect(service.publish({ versionId: V1 }, dnaViewOnly)).rejects.toThrow(
      /noManagePermission/
    );
    expect(row(RiskProfileTemplateVersion, { versionId: V1 }).status).toBe(
      RiskProfileVersionStatus.ACTIVE
    );
  });
});

// ----------------------------------------------------------------- reads

describe("get", () => {
  it("defaults to the draft, counts only active items and lists versions newest first", async () => {
    seedPublishableV1();
    seedVersion(V2, 2, RiskProfileVersionStatus.DRAFT);
    row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).draftVersionId = V2;
    await service.cloneVersion(db.manager, V1, V2);
    row(RiskProfileMeasure, { versionId: V2, code: "M01" }).status =
      RiskProfileItemStatus.ARCHIVED;

    const res = await service.get(TEMPLATE_ID);

    expect(res.data.viewingVersion.versionId).toBe(V2);
    expect(res.data.versions.map((v: any) => v.versionNumber)).toEqual([2, 1]);
    expect(res.data.counts).toEqual({
      activities: 1,
      risks: 1,
      measures: 0,
      indicators: 1,
    });
  });

  it("reads a pinned older version exactly as it was published", async () => {
    seedPublishableV1();
    seedVersion(V2, 2, RiskProfileVersionStatus.DRAFT);
    row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).draftVersionId = V2;

    const res = await service.get(TEMPLATE_ID, V1);

    expect(res.data.viewingVersion.versionId).toBe(V1);
    expect(res.data.counts.measures).toBe(1);
  });

  it("rejects an unknown template and an unknown version", async () => {
    await expect(service.get("nope")).rejects.toThrow(/templateNotFound/);
    seedPublishableV1();
    await expect(service.get(TEMPLATE_ID, "ver-99")).rejects.toThrow(/versionNotFound/);
  });
});

describe("resolveDraftOrThrow", () => {
  it("returns the open draft", async () => {
    seedPublishableV1();
    seedVersion(V2, 2, RiskProfileVersionStatus.DRAFT);
    row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).draftVersionId = V2;

    const { version } = await service.resolveDraftOrThrow(TEMPLATE_ID, db.manager);
    expect(version.versionId).toBe(V2);
  });

  it("refuses when there is no draft, which is what makes published versions immutable", async () => {
    seedPublishableV1();
    await expect(service.resolveDraftOrThrow(TEMPLATE_ID, db.manager)).rejects.toThrow(
      /noDraft/
    );
  });

  it("refuses when the template's draft pointer names a version that is not a Draft", async () => {
    seedPublishableV1();
    row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).draftVersionId = V1;

    await expect(service.resolveDraftOrThrow(TEMPLATE_ID, db.manager)).rejects.toThrow(
      /notDraftVersion/
    );
  });
});

// ----------------------------------------------------------------- ledger

describe("ledger on publish", () => {
  async function publishOneChange() {
    seedPublishableV1();
    const draftId = await service.createDraft(TEMPLATE_ID, dnaAdmin).then(
      (r) => r.data.versionId
    );
    seedMeasure(draftId, "M02");
    const res = await service.publish({ versionId: draftId }, dnaAdmin);
    return { draftId, res };
  }

  it("writes one record per publish, carrying a txId and a snapshot", async () => {
    const { draftId, res } = await publishOneChange();

    expect(ledger.records.length).toBe(1);
    const { tableName, doc } = ledger.records[0];
    expect(tableName).toBe("risk_profile_template");
    // txId is load-bearing: PgSqlLedgerService.getUniqueIndex falls through to
    // data->>'txId' for tables it does not know, so a record without it would be
    // invisible to fetchRecords.
    expect(doc.txId).toBe(draftId);
    expect(doc).toMatchObject({
      templateId: TEMPLATE_ID,
      sector: ProjectSectorEnum.AGRICULTURE,
      versionNumber: 2,
      publishedBy: "registry admin",
    });
    expect(doc.diffSummary).toMatchObject({ measureAdded: 1 });
    expect(doc.snapshot.risks[0]).toMatchObject({
      code: "R01",
      activityCode: "A1",
      sesStandards: [SesStandard.S5_DISPLACEMENT],
    });
    expect(doc.snapshot.measures.map((m: any) => m.code).sort()).toEqual(["M01", "M02"]);
    expect(res.data.ledgerTxId).toBe(draftId);
    expect(row(RiskProfileTemplateVersion, { versionId: draftId }).ledgerTxId).toBe(
      draftId
    );
  });

  it("creates the ledger table lazily, once per process", async () => {
    await publishOneChange();
    expect(ledger.createdTables).toEqual(["risk_profile_template"]);
    expect(ledger.createdIndexes).toEqual(["risk_profile_template.txId"]);
  });

  it("publishes anyway when the ledger table already exists", async () => {
    // createTable issues CREATE SEQUENCE without IF NOT EXISTS, so on every deployment
    // that has already run setup this throws. It must not take the publish with it.
    ledger.failCreateTable = true;

    const { draftId } = await publishOneChange();

    expect(row(RiskProfileTemplateVersion, { versionId: draftId }).status).toBe(
      RiskProfileVersionStatus.ACTIVE
    );
    expect(ledger.records.length).toBe(1);
  });

  it("keeps the publish when the ledger write itself fails", async () => {
    ledger.failInsert = true;

    const { draftId, res } = await publishOneChange();

    // The operational DB is authoritative for reads, so the publish stands; the missing
    // reference is what the editor header shows instead.
    expect(row(RiskProfileTemplate, { templateId: TEMPLATE_ID }).activeVersionId).toBe(
      draftId
    );
    expect(row(RiskProfileTemplateVersion, { versionId: draftId }).ledgerTxId).toBeUndefined();
    expect(res.data.ledgerTxId).toBeNull();
  });

  it("writes nothing when the publish is refused", async () => {
    seedPublishableV1();
    const draftId = (await service.createDraft(TEMPLATE_ID, dnaAdmin)).data.versionId;

    await expect(service.publish({ versionId: draftId }, dnaAdmin)).rejects.toThrow(
      /nothingToPublish/
    );
    expect(ledger.records).toEqual([]);
  });

  it("drops archived items and their links from the snapshot", async () => {
    seedPublishableV1();
    const draftId = (await service.createDraft(TEMPLATE_ID, dnaAdmin)).data.versionId;
    seedMeasure(draftId, "M02");
    Object.assign(row(RiskProfileMeasure, { versionId: draftId, code: "M01" }), {
      status: RiskProfileItemStatus.ARCHIVED,
      archiveReason: "obsolete",
    });

    await service.publish({ versionId: draftId }, dnaAdmin);

    const snapshot = ledger.records[0].doc.snapshot;
    expect(snapshot.measures.map((m: any) => m.code)).toEqual(["M02"]);
    // The link row survives in the draft - that is deliberate - but a reader of the
    // published version must not be shown a link to something archived.
    expect(snapshot.measureLinks.map((l: any) => l.measureCode)).toEqual(["M01"]);
  });
});
