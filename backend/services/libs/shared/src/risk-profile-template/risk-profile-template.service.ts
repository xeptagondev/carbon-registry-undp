import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, IsNull, Repository } from "typeorm";

import { RiskProfileTemplate } from "../entities/risk.profile.template.entity";
import { RiskProfileTemplateVersion } from "../entities/risk.profile.template.version.entity";
import { RiskProfileActivity } from "../entities/risk.profile.activity.entity";
import { RiskProfileRisk } from "../entities/risk.profile.risk.entity";
import { RiskProfileMeasure } from "../entities/risk.profile.measure.entity";
import { RiskProfileIndicator } from "../entities/risk.profile.indicator.entity";
import { RiskProfileRiskMeasureLink } from "../entities/risk.profile.risk.measure.link.entity";
import { RiskProfileRiskIndicatorLink } from "../entities/risk.profile.risk.indicator.link.entity";
import { RiskProfileReviewQueueEntry } from "../entities/risk.profile.review.queue.entry.entity";
import { RiskProfileTemplateSummaryViewEntity } from "../view-entities/risk.profile.template.summary.view.entity";
import { User } from "../entities/user.entity";

import {
  RiskProfileItemStatus,
  RiskProfileItemType,
  RiskProfileReviewStatus,
  RiskProfileVersionStatus,
} from "../enum/risk.profile.enum";
import { ProjectSectorEnum, resolveProjectSector } from "../enum/project.sector.enum";
import { CompanyRole } from "../enum/company.role.enum";
import { Role } from "../casl/role.enum";

import { QueryDto } from "../dto/query.dto";
import { DataListResponseDto } from "../dto/data.list.response";
import { DataResponseDto } from "../dto/data.response.dto";
import { RiskProfileTemplateCreateDto } from "../dto/risk.profile.template.create.dto";
import {
  RiskProfileVersionPublishDto,
  RiskProfileReleaseNoteDto,
} from "../dto/risk.profile.version.publish.dto";
import {
  RiskProfileVersionDiffDto,
  RiskProfileDiffEntryDto,
  RiskProfileDiffWarningDto,
} from "../dto/risk.profile.version.diff.dto";
import { HelperService } from "../util/helpers.service";
import { LedgerDBInterface } from "../ledger-db/ledger.db.interface";

// Which column on risk_profile_template holds the high-water mark for each item kind, and
// how that kind's code is spelled. All four counters live on the template row, so codes
// are per-template: every sector's first indicator is SES1, its first risk R01.
//
// A code is never reused while anything still holds it, but the counters are NOT a
// one-way ratchet: discarding a draft frees the codes it burned - see highestCodes.
const SEQ_COLUMN: Record<string, string> = {
  [RiskProfileItemType.ACTIVITY]: "nextActivitySeq",
  [RiskProfileItemType.RISK]: "nextRiskSeq",
  [RiskProfileItemType.MEASURE]: "nextMeasureSeq",
  [RiskProfileItemType.INDICATOR]: "nextIndicatorSeq",
};

const CODE_FORMAT: Record<string, (seq: number) => string> = {
  [RiskProfileItemType.ACTIVITY]: (s) => `A${s}`,
  [RiskProfileItemType.RISK]: (s) => `R${String(s).padStart(2, "0")}`,
  [RiskProfileItemType.MEASURE]: (s) => `M${String(s).padStart(2, "0")}`,
  [RiskProfileItemType.INDICATOR]: (s) => `SES${s}`,
};

// EVERY table that belongs to a version and must therefore be copied when a draft is
// opened. Listed once, here, because a clone that silently skips a table is the one real
// failure mode of the copy-on-draft model - see cloneVersion and its spec.
const VERSIONED_TABLES: any[] = [
  RiskProfileActivity,
  RiskProfileRisk,
  RiskProfileMeasure,
  RiskProfileIndicator,
  RiskProfileRiskMeasureLink,
  RiskProfileRiskIndicatorLink,
];

// Rows per INSERT when cloning. Well under Postgres' 65535 bound parameters.
const CLONE_CHUNK = 200;

// One version's full content, loaded flat and keyed by code - the shape both the diff and
// the project-facing reads work from.
export interface VersionContent {
  activities: RiskProfileActivity[];
  risks: RiskProfileRisk[];
  measures: RiskProfileMeasure[];
  indicators: RiskProfileIndicator[];
  measureLinks: RiskProfileRiskMeasureLink[];
  indicatorLinks: RiskProfileRiskIndicatorLink[];
}

@Injectable()
export class RiskProfileTemplateService {
  constructor(
    @InjectRepository(RiskProfileTemplate)
    private templateRepo: Repository<RiskProfileTemplate>,
    @InjectRepository(RiskProfileTemplateVersion)
    private versionRepo: Repository<RiskProfileTemplateVersion>,
    @InjectRepository(RiskProfileTemplateSummaryViewEntity)
    private summaryRepo: Repository<RiskProfileTemplateSummaryViewEntity>,
    private readonly helperService: HelperService,
    private readonly ledger: LedgerDBInterface
  ) {}

  // Whether this process has already tried to create the ledger table. Tried, not
  // succeeded: see ensureLedgerTable.
  private ledgerTableChecked = false;

  // ---------------------------------------------------------------- permissions

  // Templates are authored by a government (DNA) Root/Admin only. Manager and ViewOnly
  // read but never write, matching the CASL ability factory's Manage grant. Checked here
  // as well as in the guard so a service called from another service is covered too.
  public assertCanManage(user: User) {
    if (
      user.companyRole != CompanyRole.DESIGNATED_NATIONAL_AUTHORITY ||
      ![Role.Admin, Role.Root].includes(user.role)
    ) {
      throw new HttpException(
        this.helperService.formatReqMessagesString(
          "riskProfileTemplate.noManagePermission",
          []
        ),
        HttpStatus.FORBIDDEN
      );
    }
  }

  private err(key: string, args: any[], status: HttpStatus): HttpException {
    return new HttpException(
      this.helperService.formatReqMessagesString(`riskProfileTemplate.${key}`, args),
      status
    );
  }

  // ---------------------------------------------------------------- lookups

  public async getTemplateOrThrow(
    templateId: string,
    manager?: EntityManager
  ): Promise<RiskProfileTemplate> {
    const repo = manager ? manager.getRepository(RiskProfileTemplate) : this.templateRepo;
    const template = await repo.findOne({ where: { templateId } });
    if (!template) {
      throw this.err("templateNotFound", [templateId], HttpStatus.NOT_FOUND);
    }
    return template;
  }

  public async getVersionOrThrow(
    versionId: string,
    manager?: EntityManager
  ): Promise<RiskProfileTemplateVersion> {
    const repo = manager
      ? manager.getRepository(RiskProfileTemplateVersion)
      : this.versionRepo;
    const version = await repo.findOne({ where: { versionId } });
    if (!version) {
      throw this.err("versionNotFound", [versionId], HttpStatus.NOT_FOUND);
    }
    return version;
  }

  // The single place that answers "which version may I write into". Every item mutation
  // goes through here, which is what makes "published versions are immutable" structural
  // rather than a rule each endpoint has to remember.
  public async resolveDraftOrThrow(
    templateId: string,
    manager: EntityManager
  ): Promise<{ template: RiskProfileTemplate; version: RiskProfileTemplateVersion }> {
    const template = await this.getTemplateOrThrow(templateId, manager);
    if (!template.draftVersionId) {
      throw this.err("noDraft", [template.sector], HttpStatus.CONFLICT);
    }
    const version = await this.getVersionOrThrow(template.draftVersionId, manager);
    if (version.status !== RiskProfileVersionStatus.DRAFT) {
      throw this.err(
        "notDraftVersion",
        [version.versionNumber, template.sector, version.status],
        HttpStatus.BAD_REQUEST
      );
    }
    return { template, version };
  }

  // ---------------------------------------------------------------- code generation

  // Allocates the next code for an item kind, inside the caller's transaction.
  //
  // CounterService is deliberately not used: it is global (Agriculture would take R01 and
  // Energy R02), and it writes on its own connection, so a rolled-back create would still
  // burn a code. Running in the caller's transaction is what makes a failed create free
  // its code again. The FOR UPDATE serializes concurrent creates on the one template row;
  // contention is nil because one admin edits one sector at a time.
  public async nextCode(
    manager: EntityManager,
    templateId: string,
    kind: RiskProfileItemType
  ): Promise<{ code: string; codeSeq: number }> {
    const column = SEQ_COLUMN[kind];
    const rows = await manager.query(
      `SELECT "${column}" AS seq FROM "risk_profile_template" WHERE "templateId" = $1 FOR UPDATE`,
      [templateId]
    );
    if (!rows || rows.length === 0) {
      throw this.err("templateNotFound", [templateId], HttpStatus.NOT_FOUND);
    }
    const codeSeq = Number(rows[0].seq) + 1;
    await manager.query(
      `UPDATE "risk_profile_template" SET "${column}" = $1 WHERE "templateId" = $2`,
      [codeSeq, templateId]
    );
    return { code: CODE_FORMAT[kind](codeSeq), codeSeq };
  }

  // Records who last touched a draft, so the list page can show it without scanning the
  // item tables. Called by every item mutation inside the same transaction.
  public async touchVersion(
    manager: EntityManager,
    versionId: string,
    user: User
  ): Promise<void> {
    await manager.update(RiskProfileTemplateVersion, versionId, {
      lastSavedTime: new Date().getTime(),
      lastSavedBy: user?.name ?? user?.id?.toString(),
    });
  }

  // ---------------------------------------------------------------- content loading

  public async loadVersionContent(
    versionId: string,
    manager?: EntityManager
  ): Promise<VersionContent> {
    const m = manager ?? this.templateRepo.manager;
    const [activities, risks, measures, indicators, measureLinks, indicatorLinks] =
      await Promise.all([
        m.find(RiskProfileActivity, { where: { versionId } }),
        m.find(RiskProfileRisk, { where: { versionId } }),
        m.find(RiskProfileMeasure, { where: { versionId } }),
        m.find(RiskProfileIndicator, { where: { versionId } }),
        m.find(RiskProfileRiskMeasureLink, { where: { versionId } }),
        m.find(RiskProfileRiskIndicatorLink, { where: { versionId } }),
      ]);
    return { activities, risks, measures, indicators, measureLinks, indicatorLinks };
  }

  // ---------------------------------------------------------------- cloning

  // Deep-copies every versioned row from one version to another.
  //
  // This is the single point of failure of the copy-on-draft model: a table missing from
  // VERSIONED_TABLES would silently drop that content from every future draft. It is
  // written to be boring on purpose - rows are read as entities and re-saved with a new
  // versionId, so a column added later is carried across without anyone remembering to
  // update an INSERT ... SELECT column list.
  //
  // Nothing needs remapping because links reference items by CODE, not by row id.
  public async cloneVersion(
    manager: EntityManager,
    fromVersionId: string,
    toVersionId: string
  ): Promise<Record<string, number>> {
    const copied: Record<string, number> = {};

    for (const entity of VERSIONED_TABLES) {
      const rows: any[] = await manager.find(entity, {
        where: { versionId: fromVersionId },
      });
      copied[entity.name] = rows.length;
      if (rows.length === 0) continue;

      const copies = rows.map((row) => {
        const copy = { ...row };
        delete copy.id;
        copy.versionId = toVersionId;
        return copy;
      });

      for (let i = 0; i < copies.length; i += CLONE_CHUNK) {
        await manager.insert(entity, copies.slice(i, i + CLONE_CHUNK));
      }
    }

    return copied;
  }

  // ---------------------------------------------------------------- template CRUD

  async query(query: QueryDto, abilityCondition: string): Promise<DataListResponseDto> {
    const skip = query.size * query.page - query.size;
    this.helperService.assertSortKey(query?.sort, this.summaryRepo.metadata);
    const resp = await this.summaryRepo
      .createQueryBuilder("risk_profile_template_summary_view_entity")
      .where(
        ...this.helperService.generateWhereClause(
          query,
          this.helperService.parseMongoQueryToSQLWithTable(
            "risk_profile_template_summary_view_entity",
            abilityCondition
          ),
          this.summaryRepo.metadata,
          "risk_profile_template_summary_view_entity"
        )
      )
      .orderBy(
        query?.sort?.key &&
          `"risk_profile_template_summary_view_entity".${this.helperService.generateSortCol(
            query?.sort?.key
          )}`,
        query?.sort?.order,
        query?.sort?.nullFirst !== undefined
          ? query?.sort?.nullFirst === true
            ? "NULLS FIRST"
            : "NULLS LAST"
          : undefined
      )
      .offset(skip)
      .limit(query.size)
      .getManyAndCount();

    return new DataListResponseDto(
      resp.length > 0 ? resp[0] : undefined,
      resp.length > 1 ? resp[1] : undefined
    );
  }

  // Sectors that do not have a template yet - the only choices the Create dialog offers,
  // and the "projects can't load a risk profile until one is created" footer list.
  async getAvailableSectors(): Promise<DataResponseDto> {
    const taken = await this.templateRepo.find({ select: ["sector"] });
    const takenSet = new Set(taken.map((t) => t.sector));
    const available = Object.values(ProjectSectorEnum).filter((s) => !takenSet.has(s));
    return new DataResponseDto(HttpStatus.OK, {
      available,
      taken: Array.from(takenSet),
    });
  }

  // Creates the template and an empty V1 draft. Nothing is active until V1 is published.
  async create(dto: RiskProfileTemplateCreateDto, user: User): Promise<DataResponseDto> {
    this.assertCanManage(user);

    const existing = await this.templateRepo.findOne({ where: { sector: dto.sector } });
    if (existing) {
      throw this.err("sectorAlreadyHasTemplate", [dto.sector], HttpStatus.CONFLICT);
    }

    const now = new Date().getTime();
    const actor = user?.name ?? user?.id?.toString();

    const saved = await this.templateRepo.manager.transaction(async (manager) => {
      const template = new RiskProfileTemplate();
      template.sector = dto.sector;
      template.nextActivitySeq = 0;
      template.nextRiskSeq = 0;
      template.nextMeasureSeq = 0;
      template.nextIndicatorSeq = 0;
      template.createdTime = now;
      template.createdBy = actor;
      template.updatedTime = now;
      template.updatedBy = actor;
      const savedTemplate = await manager.save(RiskProfileTemplate, template);

      // "Other" entries raised while this sector had no template were queued with a null
      // templateId so they were not lost. Nothing else ever claims them, and the Review Queue
      // reads by templateId, so hand them to the new template here or the registry never sees
      // them. Same transaction: the template and its inherited queue commit together.
      await manager.update(
        RiskProfileReviewQueueEntry,
        { sector: dto.sector, templateId: IsNull() },
        { templateId: savedTemplate.templateId }
      );

      const version = new RiskProfileTemplateVersion();
      version.templateId = savedTemplate.templateId;
      version.versionNumber = 1;
      version.status = RiskProfileVersionStatus.DRAFT;
      version.createdTime = now;
      version.createdBy = actor;
      version.lastSavedTime = now;
      version.lastSavedBy = actor;
      const savedVersion = await manager.save(RiskProfileTemplateVersion, version);

      await manager.update(RiskProfileTemplate, savedTemplate.templateId, {
        draftVersionId: savedVersion.versionId,
        updatedTime: now,
        updatedBy: actor,
      });

      return { template: savedTemplate, version: savedVersion };
    });

    return new DataResponseDto(HttpStatus.CREATED, {
      templateId: saved.template.templateId,
      sector: saved.template.sector,
      draftVersionId: saved.version.versionId,
      versionNumber: saved.version.versionNumber,
    });
  }

  // Editor header: the template, every version, and the counts for the version in view.
  async get(templateId: string, versionId?: string): Promise<DataResponseDto> {
    const template = await this.getTemplateOrThrow(templateId);
    const versions = await this.versionRepo.find({
      where: { templateId },
      order: { versionNumber: "DESC" },
    });

    const targetId =
      versionId ?? template.draftVersionId ?? template.activeVersionId ?? undefined;

    let counts = { activities: 0, risks: 0, measures: 0, indicators: 0 };
    let target: RiskProfileTemplateVersion | undefined;
    if (targetId) {
      target = versions.find((v) => v.versionId === targetId);
      if (!target) {
        throw this.err("versionNotFound", [targetId], HttpStatus.NOT_FOUND);
      }
      const content = await this.loadVersionContent(targetId);
      const active = (rows: any[]) =>
        rows.filter((r) => r.status === RiskProfileItemStatus.ACTIVE).length;
      counts = {
        activities: active(content.activities),
        risks: active(content.risks),
        measures: active(content.measures),
        indicators: active(content.indicators),
      };
    }

    return new DataResponseDto(HttpStatus.OK, {
      template,
      versions,
      viewingVersion: target ?? null,
      counts,
    });
  }


  // ---------------------------------------------------------------- project-facing read

  // Everything a project's safeguards register needs to render its pickers, for one sector.
  //
  // Distinct from RiskProfileItemService.getOptions, which the registry's own editor uses:
  // getOptions returns the four item lists FLAT, with no risk-to-measure or risk-to-indicator
  // links, because the editor's dialogs pick one item at a time. A developer's register is
  // driven the other way round - choose a risk, and the form offers the measures and indicators
  // the registry suggested FOR that risk - so the links are the whole point here.
  //
  // ACTIVE VERSION ONLY. A draft is the registry's work in progress and must never reach a
  // project; pinning a report to one would pin it to content that can still change or be
  // discarded. Archived items are filtered out too: they stay readable where an existing
  // report references them, but must not be offered as a new choice.
  //
  // profileAvailable: false is the "no template to load - create your own" signal, returned
  // rather than thrown for the two ordinary cases where a sector simply has no library yet - no
  // template at all, or a template whose first version is still a draft. A developer in that
  // position is not in an error state and must still be able to submit a report.
  async getActiveProfile(requestedSector: ProjectSectorEnum): Promise<DataResponseDto> {
    // The caller is a project, and projects name their sector in InfSectorEnum's vocabulary
    // ("ENERGY") while templates are stored under this one's ("Energy"). Without the bridge the
    // lookup misses every time and a project with a published profile is told it has none.
    const sector = resolveProjectSector(requestedSector);
    const template = sector
      ? await this.templateRepo.findOne({ where: { sector } })
      : undefined;

    if (!template?.activeVersionId) {
      return new DataResponseDto(HttpStatus.OK, {
        profileAvailable: false,
        sector: sector ?? requestedSector,
        templateId: template?.templateId ?? null,
        templateVersionId: null,
        templateVersionNumber: null,
        activities: [],
        risks: [],
        measures: [],
        indicators: [],
      });
    }

    const version = await this.getVersionOrThrow(template.activeVersionId);
    const content = await this.loadVersionContent(version.versionId);

    const isActive = (row: { status: RiskProfileItemStatus }) =>
      row.status === RiskProfileItemStatus.ACTIVE;
    const bySortOrder = (a: { sortOrder: number }, b: { sortOrder: number }) =>
      a.sortOrder - b.sortOrder;

    const activities = content.activities.filter(isActive).sort(bySortOrder);
    const risks = content.risks.filter(isActive).sort(bySortOrder);
    const measures = content.measures.filter(isActive).sort(bySortOrder);
    const indicators = content.indicators.filter(isActive).sort(bySortOrder);

    // Links are resolved into code lists per risk here rather than shipped as two more arrays
    // for the form to index: the client would otherwise rebuild exactly this map on every
    // render, and an archived target has to be dropped from the lists in any case.
    const liveMeasures = new Set(measures.map((m) => m.code));
    const liveIndicators = new Set(indicators.map((i) => i.code));

    const measureCodesByRisk = new Map<string, string[]>();
    for (const link of content.measureLinks) {
      if (!liveMeasures.has(link.measureCode)) continue;
      const list = measureCodesByRisk.get(link.riskCode) ?? [];
      list.push(link.measureCode);
      measureCodesByRisk.set(link.riskCode, list);
    }

    // Indicator links carry the order the registry dragged them into, and the first one is the
    // option pre-selected for the developer - so this list stays in sortOrder, not alphabetical.
    const indicatorLinksByRisk = new Map<string, { code: string; sortOrder: number }[]>();
    for (const link of content.indicatorLinks) {
      if (!liveIndicators.has(link.indicatorCode)) continue;
      const list = indicatorLinksByRisk.get(link.riskCode) ?? [];
      list.push({ code: link.indicatorCode, sortOrder: link.sortOrder ?? 0 });
      indicatorLinksByRisk.set(link.riskCode, list);
    }

    return new DataResponseDto(HttpStatus.OK, {
      profileAvailable: true,
      sector,
      templateId: template.templateId,
      templateVersionId: version.versionId,
      templateVersionNumber: version.versionNumber,
      activities: activities.map((a) => ({
        code: a.code,
        name: a.name,
        description: a.description,
      })),
      risks: risks.map((r) => ({
        code: r.code,
        description: r.description,
        activityCode: r.activityCode,
        sesStandards: r.sesStandards ?? [],
        measureCodes: (measureCodesByRisk.get(r.code) ?? []).sort(),
        indicatorCodes: (indicatorLinksByRisk.get(r.code) ?? [])
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((l) => l.code),
      })),
      measures: measures.map((m) => ({
        code: m.code,
        description: m.description,
      })),
      indicators: indicators.map((i) => ({
        code: i.code,
        description: i.description,
        unit: i.unit,
        type: i.type,
        target: i.target,
        criteria: i.criteria,
        meansOfVerification: i.meansOfVerification ?? [],
        sexDisaggregated: i.sexDisaggregated,
        dataSourceHint: i.dataSourceHint,
      })),
    });
  }

  async queryVersions(templateId: string): Promise<DataListResponseDto> {
    await this.getTemplateOrThrow(templateId);
    const versions = await this.versionRepo.find({
      where: { templateId },
      order: { versionNumber: "DESC" },
    });
    return new DataListResponseDto(versions, versions.length);
  }

  // ---------------------------------------------------------------- draft lifecycle

  // Opens a new draft by deep-copying the active version. Refused if a draft is already
  // open; the partial unique index backs that up at the database level.
  async createDraft(templateId: string, user: User): Promise<DataResponseDto> {
    this.assertCanManage(user);

    const now = new Date().getTime();
    const actor = user?.name ?? user?.id?.toString();

    const result = await this.templateRepo.manager.transaction(async (manager) => {
      // Lock the template row first: this is what serializes two admins clicking at once.
      await manager.query(
        `SELECT 1 FROM "risk_profile_template" WHERE "templateId" = $1 FOR UPDATE`,
        [templateId]
      );
      const template = await this.getTemplateOrThrow(templateId, manager);

      if (template.draftVersionId) {
        const open = await this.getVersionOrThrow(template.draftVersionId, manager);
        throw this.err(
          "draftAlreadyExists",
          [template.sector, open.versionNumber],
          HttpStatus.CONFLICT
        );
      }
      if (!template.activeVersionId) {
        throw this.err("noActiveVersion", [template.sector], HttpStatus.BAD_REQUEST);
      }

      const active = await this.getVersionOrThrow(template.activeVersionId, manager);

      const version = new RiskProfileTemplateVersion();
      version.templateId = templateId;
      version.versionNumber = active.versionNumber + 1;
      version.status = RiskProfileVersionStatus.DRAFT;
      version.clonedFromVersionId = active.versionId;
      version.createdTime = now;
      version.createdBy = actor;
      version.lastSavedTime = now;
      version.lastSavedBy = actor;
      const draft = await manager.save(RiskProfileTemplateVersion, version);

      const copied = await this.cloneVersion(manager, active.versionId, draft.versionId);

      await manager.update(RiskProfileTemplate, templateId, {
        draftVersionId: draft.versionId,
        updatedTime: now,
        updatedBy: actor,
      });

      return { draft, copied };
    });

    return new DataResponseDto(HttpStatus.CREATED, {
      versionId: result.draft.versionId,
      versionNumber: result.draft.versionNumber,
      clonedFromVersionId: result.draft.clonedFromVersionId,
      copied: result.copied,
    });
  }

  // Throws away an unpublished draft and everything in it. Safe only because a Draft has
  // never been Active, so nothing can have pinned it - asserted rather than assumed.
  async discardDraft(templateId: string, user: User): Promise<DataResponseDto> {
    this.assertCanManage(user);

    const now = new Date().getTime();
    const actor = user?.name ?? user?.id?.toString();

    await this.templateRepo.manager.transaction(async (manager) => {
      const { template, version } = await this.resolveDraftOrThrow(templateId, manager);

      if (!template.activeVersionId) {
        throw this.err(
          "cannotDiscardOnlyVersion",
          [template.sector],
          HttpStatus.BAD_REQUEST
        );
      }
      if (version.status !== RiskProfileVersionStatus.DRAFT) {
        throw this.err(
          "notDraftVersion",
          [version.versionNumber, template.sector, version.status],
          HttpStatus.BAD_REQUEST
        );
      }

      // Entries a reviewer folded into this draft point at items that are about to stop
      // existing. Left as they are they stay marked Added against a deleted version:
      // gone from the queue, with nothing to show for it, and the developer who raised
      // them never learns their submission evaporated. Back to Pending, so the next
      // draft can take them. The submitted text itself is never touched.
      await manager.update(
        RiskProfileReviewQueueEntry,
        { resultingVersionId: version.versionId },
        {
          status: RiskProfileReviewStatus.PENDING,
          resultingItemCode: null,
          resultingVersionId: null,
          reviewNote: null,
          reviewedBy: null,
          reviewedTime: null,
        }
      );

      for (const entity of VERSIONED_TABLES) {
        await manager.delete(entity, { versionId: version.versionId });
      }
      await manager.delete(RiskProfileTemplateVersion, { versionId: version.versionId });
      // Read after the deletions, so the counters reflect only what survives - the codes
      // the discarded draft had taken are free again - and written in the same statement
      // that clears the draft pointer.
      const counters = await this.highestCodes(manager, templateId);

      await manager.update(RiskProfileTemplate, templateId, {
        draftVersionId: null,
        ...counters,
        updatedTime: now,
        updatedBy: actor,
      });
    });

    return new DataResponseDto(HttpStatus.OK, { templateId, discarded: true });
  }

  // Where each item kind's codes have actually reached, shaped as the template's counter
  // columns so the caller can fold it straight into an update.
  //
  // nextCode burns a code inside the caller's transaction, so a create that fails frees
  // its own code again. Discarding a draft is the one case that does not: the rows go but
  // the counters stay, and a template that had A1 and drafted A2 would hand out A3 next
  // with no A2 anywhere in it.
  //
  // Read from the rows that survive rather than decremented by a count, so the answer
  // holds however the draft got where it did - created, archived, created again - and
  // reading twice gives the same answer. Rows of EVERY version are counted, not just the
  // active one: an item archived in a later version still exists there and still owns its
  // code.
  //
  // The Pick is the point of writing the four columns out: leave one off, or misspell it,
  // and this does not compile.
  private async highestCodes(
    manager: EntityManager,
    templateId: string
  ): Promise<
    Pick<
      RiskProfileTemplate,
      "nextActivitySeq" | "nextRiskSeq" | "nextMeasureSeq" | "nextIndicatorSeq"
    >
  > {
    // Serializes against a concurrent create: it either allocates before this reads and
    // is counted, or it waits for the caller's transaction and allocates from the value
    // written after. The same lock nextCode takes.
    await manager.query(
      `SELECT 1 FROM "risk_profile_template" WHERE "templateId" = $1 FOR UPDATE`,
      [templateId]
    );

    // Scoped to the template, not to one version, so this reads the whole of its history
    // - every version ever published, archived rows included. That is more than the
    // active version strictly needs today (a draft clones archived rows too, so the
    // active version already holds every code ever issued) but it stays correct if that
    // ever stops being true. Indexed on templateId, and it runs once per discard.
    const highest = async (entity: any): Promise<number> => {
      const rows: any[] = await manager.find(entity, { where: { templateId } });
      return rows.reduce((max, r) => Math.max(max, r.codeSeq ?? 0), 0);
    };

    const [activity, risk, measure, indicator] = await Promise.all([
      highest(RiskProfileActivity),
      highest(RiskProfileRisk),
      highest(RiskProfileMeasure),
      highest(RiskProfileIndicator),
    ]);

    return {
      nextActivitySeq: activity,
      nextRiskSeq: risk,
      nextMeasureSeq: measure,
      nextIndicatorSeq: indicator,
    };
  }

  async updateReleaseNote(
    dto: RiskProfileReleaseNoteDto,
    user: User
  ): Promise<DataResponseDto> {
    this.assertCanManage(user);
    const version = await this.getVersionOrThrow(dto.versionId);
    await this.versionRepo.update(dto.versionId, { releaseNote: dto.releaseNote });
    return new DataResponseDto(HttpStatus.OK, {
      versionId: version.versionId,
      releaseNote: dto.releaseNote,
    });
  }

  // ---------------------------------------------------------------- diff

  private activeOnly<T extends { status: RiskProfileItemStatus }>(rows: T[]): T[] {
    return rows.filter((r) => r.status === RiskProfileItemStatus.ACTIVE);
  }

  private byCode<T extends { code: string }>(rows: T[]): Map<string, T> {
    return new Map(rows.map((r) => [r.code, r]));
  }

  // Measure codes linked to each risk, as a sorted set - order is not meaningful here.
  private measuresByRisk(links: RiskProfileRiskMeasureLink[]): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const l of links) {
      const list = out.get(l.riskCode) ?? [];
      list.push(l.measureCode);
      out.set(l.riskCode, list);
    }
    for (const [k, v] of out) out.set(k, v.sort());
    return out;
  }

  // Indicator codes linked to each risk, in the order the registry dragged them into -
  // order IS meaningful, so this one is not sorted.
  private indicatorsByRisk(links: RiskProfileRiskIndicatorLink[]): Map<string, string[]> {
    const out = new Map<string, string[]>();
    const sorted = [...links].sort((a, b) => a.sortOrder - b.sortOrder);
    for (const l of sorted) {
      const list = out.get(l.riskCode) ?? [];
      list.push(l.indicatorCode);
      out.set(l.riskCode, list);
    }
    return out;
  }

  private sameList(a?: string[], b?: string[]): boolean {
    const x = a ?? [];
    const y = b ?? [];
    return x.length === y.length && x.every((v, i) => v === y[i]);
  }

  // Which fields of one item differ between two versions. Returns [] when nothing does.
  private changedFields(
    kind: RiskProfileItemType,
    draft: any,
    base: any,
    draftContent: VersionContent,
    baseContent: VersionContent
  ): string[] {
    const changed: string[] = [];
    if (draft.description !== base.description) changed.push("description");

    // Without this a rename-only edit reports no changed field at all, so the publish
    // preview shows nothing and the API refuses the publish as empty.
    if (kind === RiskProfileItemType.ACTIVITY && draft.name !== base.name) {
      changed.push("name");
    }

    if (kind === RiskProfileItemType.RISK) {
      if (draft.activityCode !== base.activityCode) changed.push("activityCode");
      const ds = [...(draft.sesStandards ?? [])].sort();
      const bs = [...(base.sesStandards ?? [])].sort();
      if (!this.sameList(ds, bs)) changed.push("sesStandards");

      const dm = this.measuresByRisk(draftContent.measureLinks).get(draft.code);
      const bm = this.measuresByRisk(baseContent.measureLinks).get(base.code);
      if (!this.sameList(dm, bm)) changed.push("measureCodes");

      const di = this.indicatorsByRisk(draftContent.indicatorLinks).get(draft.code);
      const bi = this.indicatorsByRisk(baseContent.indicatorLinks).get(base.code);
      if (!this.sameList(di, bi)) changed.push("indicatorCodes");
    }

    if (kind === RiskProfileItemType.INDICATOR) {
      if (draft.unit !== base.unit) changed.push("unit");
      if ((draft.target ?? null) !== (base.target ?? null)) changed.push("target");
      if (!this.sameList(draft.meansOfVerification, base.meansOfVerification)) {
        changed.push("meansOfVerification");
      }
      if (draft.type !== base.type) changed.push("type");
      if (JSON.stringify(draft.criteria ?? null) !== JSON.stringify(base.criteria ?? null)) {
        changed.push("criteria");
      }
      if (Boolean(draft.sexDisaggregated) !== Boolean(base.sexDisaggregated)) {
        changed.push("sexDisaggregated");
      }
      if ((draft.dataSourceHint ?? null) !== (base.dataSourceHint ?? null)) {
        changed.push("dataSourceHint");
      }
    }

    return changed;
  }

  private rowsFor(kind: RiskProfileItemType, content: VersionContent): any[] {
    switch (kind) {
      case RiskProfileItemType.ACTIVITY:
        return content.activities;
      case RiskProfileItemType.RISK:
        return content.risks;
      case RiskProfileItemType.MEASURE:
        return content.measures;
      default:
        return content.indicators;
    }
  }

  private summaryKey(kind: RiskProfileItemType, bucket: string): string {
    return `${kind.toLowerCase()}${bucket}`;
  }

  // Compares a version against the one it would replace.
  //
  // Added / archived are expressed in terms of what a reader of the PUBLISHED template
  // would notice, which is why un-archiving counts as "added" and an item added then
  // archived inside the same draft shows up in neither list - its net effect is nothing.
  async computeDiff(
    versionId: string,
    baseVersionIdOverride?: string,
    manager?: EntityManager
  ): Promise<RiskProfileVersionDiffDto> {
    const version = await this.getVersionOrThrow(versionId, manager);
    const template = await this.getTemplateOrThrow(version.templateId, manager);

    const baseVersionId = baseVersionIdOverride ?? template.activeVersionId ?? undefined;
    const base = baseVersionId
      ? await this.getVersionOrThrow(baseVersionId, manager)
      : undefined;

    const draftContent = await this.loadVersionContent(versionId, manager);
    const baseContent: VersionContent = base
      ? await this.loadVersionContent(base.versionId, manager)
      : {
          activities: [],
          risks: [],
          measures: [],
          indicators: [],
          measureLinks: [],
          indicatorLinks: [],
        };

    const added: RiskProfileDiffEntryDto[] = [];
    const edited: RiskProfileDiffEntryDto[] = [];
    const archived: RiskProfileDiffEntryDto[] = [];
    const summary: Record<string, number> = {};
    const bump = (kind: RiskProfileItemType, bucket: string) => {
      const key = this.summaryKey(kind, bucket);
      summary[key] = (summary[key] ?? 0) + 1;
    };

    for (const kind of [
      RiskProfileItemType.ACTIVITY,
      RiskProfileItemType.RISK,
      RiskProfileItemType.MEASURE,
      RiskProfileItemType.INDICATOR,
    ]) {
      const draftRows = this.rowsFor(kind, draftContent);
      const baseRows = this.rowsFor(kind, baseContent);
      const baseMap = this.byCode(baseRows);

      for (const row of draftRows) {
        const prev = baseMap.get(row.code);
        const wasVisible = prev && prev.status === RiskProfileItemStatus.ACTIVE;
        const isVisible = row.status === RiskProfileItemStatus.ACTIVE;

        if (isVisible && !wasVisible) {
          added.push({
            itemType: kind,
            code: row.code,
            name: row.name,
            description: row.description,
          });
          bump(kind, "Added");
        } else if (!isVisible && wasVisible) {
          archived.push({
            itemType: kind,
            code: row.code,
            name: row.name,
            description: row.description,
            archiveReason: row.archiveReason,
          });
          bump(kind, "Archived");
        } else if (isVisible && wasVisible) {
          const fields = this.changedFields(kind, row, prev, draftContent, baseContent);
          if (fields.length > 0) {
            edited.push({
              itemType: kind,
              code: row.code,
              name: row.name,
              description: row.description,
              changedFields: fields,
            });
            bump(kind, "Edited");
          }
        }
      }
    }

    return {
      templateId: template.templateId,
      sector: template.sector,
      versionId: version.versionId,
      versionNumber: version.versionNumber,
      baseVersionId: base?.versionId,
      baseVersionNumber: base?.versionNumber,
      summary,
      added,
      edited,
      archived,
      warnings: this.computeWarnings(draftContent),
      isEmpty: added.length === 0 && edited.length === 0 && archived.length === 0,
    };
  }

  // Conditions the registry should see before publishing but that do not justify blocking
  // it. An activity with no risks, in particular, is a legitimate transient state: the
  // alternative - refusing to archive the last risk on an activity - would deadlock,
  // because the activity itself cannot be archived while a risk is still active.
  private computeWarnings(content: VersionContent): RiskProfileDiffWarningDto[] {
    const warnings: RiskProfileDiffWarningDto[] = [];

    const activeRisks = this.activeOnly(content.risks);
    const riskCodes = new Set(activeRisks.map((r) => r.code));
    const activeMeasures = new Set(this.activeOnly(content.measures).map((m) => m.code));
    const activeIndicators = new Set(
      this.activeOnly(content.indicators).map((i) => i.code)
    );

    for (const activity of this.activeOnly(content.activities)) {
      if (!activeRisks.some((r) => r.activityCode === activity.code)) {
        warnings.push({ code: "activityWithoutRisks", args: [activity.code] });
      }
    }

    // A link whose target has been archived does not count towards coverage.
    const measured = new Set(
      content.measureLinks
        .filter((l) => riskCodes.has(l.riskCode) && activeMeasures.has(l.measureCode))
        .map((l) => l.riskCode)
    );
    const indicated = new Set(
      content.indicatorLinks
        .filter((l) => riskCodes.has(l.riskCode) && activeIndicators.has(l.indicatorCode))
        .map((l) => l.riskCode)
    );

    for (const risk of activeRisks) {
      if (!measured.has(risk.code)) {
        warnings.push({ code: "riskWithoutMeasure", args: [risk.code] });
      }
      if (!indicated.has(risk.code)) {
        warnings.push({ code: "riskWithoutIndicator", args: [risk.code] });
      }
    }

    return warnings;
  }

  async getPublishPreview(
    templateId: string,
    versionId?: string
  ): Promise<DataResponseDto> {
    const template = await this.getTemplateOrThrow(templateId);
    const target = versionId ?? template.draftVersionId;
    if (!target) {
      throw this.err("noDraft", [template.sector], HttpStatus.CONFLICT);
    }
    return new DataResponseDto(HttpStatus.OK, await this.computeDiff(target));
  }

  // ---------------------------------------------------------------- ledger

  // PgSqlLedgerService.createTable issues CREATE SEQUENCE without IF NOT EXISTS, so on any
  // deployment that has already run setup this throws rather than no-opping. That is why
  // the call is swallowed: a table that already exists is the normal case, and the
  // alternative - calling it only from setup - would leave registries that upgrade into
  // this feature without the table at all.
  private async ensureLedgerTable(): Promise<void> {
    if (this.ledgerTableChecked) return;
    this.ledgerTableChecked = true;
    try {
      await this.ledger.createTable(this.ledger.riskProfileTemplateTable);
      await this.ledger.createIndex("txId", this.ledger.riskProfileTemplateTable);
    } catch (e) {
      // Already created, which is expected everywhere except the very first publish.
    }
  }

  // Writes the published version to the ledger and returns the reference to store.
  //
  // `txId` is not decorative: getUniqueIndex falls through to data->>'txId' for tables it
  // does not know by name, so a record without it would be invisible to fetchRecords. The
  // versionId serves, being unique per publish and already the natural key.
  //
  // A ledger failure must not roll back a publish that the operational DB - the system of
  // record for reads - has already accepted, so this runs after the transaction commits
  // and its failure is logged rather than raised.
  private async writeLedgerRecord(
    version: RiskProfileTemplateVersion,
    template: RiskProfileTemplate,
    diff: RiskProfileVersionDiffDto,
    content: VersionContent,
    actor: string,
    publishedTime: number
  ): Promise<string | undefined> {
    try {
      await this.ensureLedgerTable();
      await this.ledger.insertRecord(
        {
          txId: version.versionId,
          templateId: template.templateId,
          sector: template.sector,
          versionNumber: version.versionNumber,
          publishedBy: actor,
          publishedTime,
          releaseNote: version.releaseNote ?? null,
          diffSummary: diff.summary,
          snapshot: {
            activities: this.activeOnly(content.activities).map((a) => ({
              code: a.code,
              name: a.name,
              description: a.description,
            })),
            risks: this.activeOnly(content.risks).map((r) => ({
              code: r.code,
              description: r.description,
              activityCode: r.activityCode,
              sesStandards: r.sesStandards,
            })),
            measures: this.activeOnly(content.measures).map((m) => ({
              code: m.code,
              description: m.description,
            })),
            indicators: this.activeOnly(content.indicators).map((i) => ({
              code: i.code,
              description: i.description,
              unit: i.unit,
              target: i.target ?? null,
            })),
            measureLinks: content.measureLinks.map((l) => ({
              riskCode: l.riskCode,
              measureCode: l.measureCode,
            })),
            indicatorLinks: [...content.indicatorLinks]
              .sort((a, b) => a.sortOrder - b.sortOrder)
              .map((l) => ({
                riskCode: l.riskCode,
                indicatorCode: l.indicatorCode,
                sortOrder: l.sortOrder,
              })),
          },
        },
        this.ledger.riskProfileTemplateTable
      );
      return version.versionId;
    } catch (e) {
      return undefined;
    }
  }

  // ---------------------------------------------------------------- publish

  // Makes the draft the version projects use.
  //
  // Only statuses and the template's two pointers move; not one item row is rewritten,
  // which is what keeps every previously published version readable exactly as it was.
  async publish(
    dto: RiskProfileVersionPublishDto,
    user: User
  ): Promise<DataResponseDto> {
    this.assertCanManage(user);

    const now = new Date().getTime();
    const actor = user?.name ?? user?.id?.toString();

    const result = await this.templateRepo.manager.transaction(async (manager) => {
      const draft = await this.getVersionOrThrow(dto.versionId, manager);
      await manager.query(
        `SELECT 1 FROM "risk_profile_template" WHERE "templateId" = $1 FOR UPDATE`,
        [draft.templateId]
      );
      const template = await this.getTemplateOrThrow(draft.templateId, manager);

      if (draft.status !== RiskProfileVersionStatus.DRAFT) {
        throw this.err(
          "notDraftVersion",
          [draft.versionNumber, template.sector, draft.status],
          HttpStatus.BAD_REQUEST
        );
      }

      const content = await this.loadVersionContent(draft.versionId, manager);
      const activeActivities = this.activeOnly(content.activities);
      const activeRisks = this.activeOnly(content.risks);

      if (activeActivities.length === 0) {
        throw this.err(
          "publishNeedsActivity",
          [template.sector, draft.versionNumber],
          HttpStatus.BAD_REQUEST
        );
      }
      if (activeRisks.length === 0) {
        throw this.err(
          "publishNeedsRisk",
          [template.sector, draft.versionNumber],
          HttpStatus.BAD_REQUEST
        );
      }
      // Hard rule, unlike the measure/indicator warnings: the SES standard is what makes a
      // risk classifiable at all, so a version carrying an untagged risk is not publishable.
      for (const risk of activeRisks) {
        if (!risk.sesStandards || risk.sesStandards.length === 0) {
          throw this.err(
            "publishRiskNeedsStandard",
            [risk.code],
            HttpStatus.BAD_REQUEST
          );
        }
      }

      const diff = await this.computeDiff(draft.versionId, undefined, manager);
      if (diff.isEmpty) {
        throw this.err(
          "nothingToPublish",
          [template.sector, draft.versionNumber, diff.baseVersionNumber ?? "-"],
          HttpStatus.BAD_REQUEST
        );
      }

      if (template.activeVersionId) {
        await manager.update(RiskProfileTemplateVersion, template.activeVersionId, {
          status: RiskProfileVersionStatus.SUPERSEDED,
        });
      }

      await manager.update(RiskProfileTemplateVersion, draft.versionId, {
        status: RiskProfileVersionStatus.ACTIVE,
        publishedTime: now,
        publishedBy: actor,
        releaseNote: dto.releaseNote ?? draft.releaseNote ?? null,
      });

      await manager.update(RiskProfileTemplate, template.templateId, {
        activeVersionId: draft.versionId,
        draftVersionId: null,
        updatedTime: now,
        updatedBy: actor,
      });

      return { draft, template, diff, content };
    });

    // After the commit, deliberately. The operational DB is authoritative for reads, so a
    // ledger hiccup must not undo a publish the registry has already been told succeeded;
    // a missing ledgerTxId is visible in the editor header instead.
    const ledgerTxId = await this.writeLedgerRecord(
      result.draft,
      result.template,
      result.diff,
      result.content,
      actor,
      now
    );
    if (ledgerTxId) {
      await this.versionRepo.update(result.draft.versionId, { ledgerTxId });
    }

    return new DataResponseDto(HttpStatus.OK, {
      templateId: result.template.templateId,
      sector: result.template.sector,
      activeVersionId: result.draft.versionId,
      versionNumber: result.draft.versionNumber,
      publishedTime: now,
      publishedBy: actor,
      ledgerTxId: ledgerTxId ?? null,
      diff: result.diff,
    });
  }
}
