import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, In, Repository } from "typeorm";

import { RiskProfileActivity } from "../entities/risk.profile.activity.entity";
import { RiskProfileRisk } from "../entities/risk.profile.risk.entity";
import { RiskProfileMeasure } from "../entities/risk.profile.measure.entity";
import { RiskProfileIndicator } from "../entities/risk.profile.indicator.entity";
import { RiskProfileRiskMeasureLink } from "../entities/risk.profile.risk.measure.link.entity";
import { RiskProfileRiskIndicatorLink } from "../entities/risk.profile.risk.indicator.link.entity";
import { RiskProfileTemplateVersion } from "../entities/risk.profile.template.version.entity";
import { User } from "../entities/user.entity";

import { RiskProfileItemStatus, RiskProfileItemType } from "../enum/risk.profile.enum";

import { DataListResponseDto } from "../dto/data.list.response";
import { DataResponseDto } from "../dto/data.response.dto";
import { RiskProfileItemQueryDto } from "../dto/risk.profile.item.query.dto";
import {
  RiskProfileItemArchiveDto,
  RiskProfileItemIdDto,
  RiskProfileIndicatorOrderDto,
} from "../dto/risk.profile.item.action.dto";
import {
  RiskProfileActivityCreateDto,
  RiskProfileActivityUpdateDto,
  RiskProfileIndicatorCreateDto,
  RiskProfileIndicatorUpdateDto,
  RiskProfileMeasureCreateDto,
  RiskProfileMeasureUpdateDto,
  RiskProfileRiskCreateDto,
  RiskProfileRiskUpdateDto,
} from "../dto/risk.profile.item.write.dto";

import { HelperService } from "../util/helpers.service";
import { RiskProfileTemplateService } from "./risk-profile-template.service";

export type RiskProfileItemKind = "activity" | "risk" | "measure" | "indicator";

// One table of facts per item kind, so the generic create/update/archive paths below stay
// parameterized rather than duplicated four times.
const KINDS: Record<
  RiskProfileItemKind,
  { entity: any; type: RiskProfileItemType; table: string; label: string }
> = {
  activity: {
    entity: RiskProfileActivity,
    type: RiskProfileItemType.ACTIVITY,
    table: "risk_profile_activity",
    label: "Activity",
  },
  risk: {
    entity: RiskProfileRisk,
    type: RiskProfileItemType.RISK,
    table: "risk_profile_risk",
    label: "Risk",
  },
  measure: {
    entity: RiskProfileMeasure,
    type: RiskProfileItemType.MEASURE,
    table: "risk_profile_measure",
    label: "Measure",
  },
  indicator: {
    entity: RiskProfileIndicator,
    type: RiskProfileItemType.INDICATOR,
    table: "risk_profile_indicator",
    label: "Indicator",
  },
};

// Columns a client may sort by, per kind. generateSortCol only wraps the key in quotes
// and the result goes straight into ORDER BY, so an unchecked key is attacker-controlled
// SQL. The other derived columns the lists show - a risk's measure count, a measure's
// linked risks - are absent: they are assembled after paging and cannot be ordered here.
const SORTABLE: Record<RiskProfileItemKind, string[]> = {
  // codeSeq rather than code, so A10 sorts after A2 instead of before it. riskCount is
  // not a column on the table - see query() for how it is ordered.
  activity: ["codeSeq", "name", "description", "status", "riskCount"],
  risk: ["codeSeq", "description", "activityCode", "status"],
  measure: ["codeSeq", "description", "status"],
  indicator: ["codeSeq", "description", "type", "status"],
};

const MAX_MEANS_OF_VERIFICATION = 20;
const MAX_OPTIONS = 500;

@Injectable()
export class RiskProfileItemService {
  constructor(
    @InjectRepository(RiskProfileActivity)
    private activityRepo: Repository<RiskProfileActivity>,
    @InjectRepository(RiskProfileRisk)
    private riskRepo: Repository<RiskProfileRisk>,
    @InjectRepository(RiskProfileMeasure)
    private measureRepo: Repository<RiskProfileMeasure>,
    @InjectRepository(RiskProfileIndicator)
    private indicatorRepo: Repository<RiskProfileIndicator>,
    private readonly templateService: RiskProfileTemplateService,
    private readonly helperService: HelperService
  ) {}

  // ---------------------------------------------------------------- plumbing

  private err(key: string, args: any[], status: HttpStatus): HttpException {
    return new HttpException(
      this.helperService.formatReqMessagesString(`riskProfileTemplate.${key}`, args),
      status
    );
  }

  private kindOrThrow(kind: string): RiskProfileItemKind {
    if (!Object.prototype.hasOwnProperty.call(KINDS, kind)) {
      throw this.err("invalidItemKind", [kind], HttpStatus.BAD_REQUEST);
    }
    return kind as RiskProfileItemKind;
  }

  private repoFor(kind: RiskProfileItemKind): Repository<any> {
    switch (kind) {
      case "activity":
        return this.activityRepo;
      case "risk":
        return this.riskRepo;
      case "measure":
        return this.measureRepo;
      default:
        return this.indicatorRepo;
    }
  }

  // Loads the row and proves it belongs to the template's OPEN DRAFT. This single check,
  // reached by every mutation, is what makes published versions immutable: a client can
  // only ever name a row id, and a row id that is not in the draft is refused here.
  private async resolveWritableItem(
    manager: EntityManager,
    kind: RiskProfileItemKind,
    id: string
  ): Promise<{ row: any; version: RiskProfileTemplateVersion }> {
    const row: any = await manager.findOne<any>(KINDS[kind].entity, {
      where: { id },
    });
    if (!row) {
      throw this.err("itemNotFound", [KINDS[kind].label, id], HttpStatus.NOT_FOUND);
    }
    const { version } = await this.templateService.resolveDraftOrThrow(
      row.templateId,
      manager
    );
    if (row.versionId !== version.versionId) {
      throw this.err(
        "notDraftVersion",
        [version.versionNumber, row.templateId, "a published version"],
        HttpStatus.BAD_REQUEST
      );
    }
    return { row, version };
  }

  // Codes are the only way items reference each other, so this is the referential
  // integrity check the database cannot make: a code must exist, be ACTIVE, and be in the
  // SAME version as the row pointing at it.
  public async assertCodesExist(
    manager: EntityManager,
    versionId: string,
    kind: RiskProfileItemKind,
    codes: string[]
  ): Promise<string[]> {
    const wanted = Array.from(new Set((codes ?? []).map((c) => c?.trim()).filter(Boolean)));
    if (wanted.length === 0) return [];

    const rows: any[] = await manager.find<any>(KINDS[kind].entity, {
      where: { versionId, status: RiskProfileItemStatus.ACTIVE },
    });
    const present = new Set(rows.map((r) => r.code));
    const missing = wanted.filter((c) => !present.has(c));
    if (missing.length > 0) {
      throw this.err(
        "unknownCodes",
        [KINDS[kind].label, missing.join(", ")],
        HttpStatus.BAD_REQUEST
      );
    }
    return wanted;
  }

  // assertCodesExist for an update: codes already linked are exempt from the ACTIVE
  // requirement, so an archived item that is still linked does not block the save. Order
  // is preserved - it is the indicator display order.
  private async assertAddedCodesActive(
    manager: EntityManager,
    versionId: string,
    kind: RiskProfileItemKind,
    codes: string[],
    alreadyLinked: Set<string>
  ): Promise<string[]> {
    const wanted = Array.from(
      new Set((codes ?? []).map((c) => c?.trim()).filter(Boolean))
    );
    await this.assertCodesExist(
      manager,
      versionId,
      kind,
      wanted.filter((c) => !alreadyLinked.has(c))
    );
    return wanted;
  }

  // The links of a measure or indicator, edited from the item's side: the same rows the
  // risk dialog writes, keyed the other way round. Both halves run in the caller's
  // transaction. `validate` must run BEFORE the item is written (and a code allocated),
  // `write` after it.
  private riskLinkSide(kind: "measure" | "indicator") {
    return kind === "measure"
      ? { entity: RiskProfileRiskMeasureLink, ownColumn: "measureCode" }
      : { entity: RiskProfileRiskIndicatorLink, ownColumn: "indicatorCode" };
  }

  // Validates the risk codes: unknown ones are refused, and so are archived ones unless
  // the item is already linked to them (an existing link to an archived risk survives).
  private async validateRiskCodes(
    manager: EntityManager,
    versionId: string,
    kind: "measure" | "indicator",
    itemCode: string | undefined,
    riskCodes: string[]
  ): Promise<string[]> {
    const { entity, ownColumn } = this.riskLinkSide(kind);
    const linked: any[] = itemCode
      ? await manager.find<any>(entity, { where: { versionId, [ownColumn]: itemCode } })
      : [];
    return this.assertAddedCodesActive(
      manager,
      versionId,
      "risk",
      riskCodes,
      new Set(linked.map((l) => l.riskCode))
    );
  }

  private async writeRiskLinks(
    manager: EntityManager,
    kind: "measure" | "indicator",
    row: { templateId: string; versionId: string; code: string },
    riskCodes: string[],
    actor: string
  ): Promise<void> {
    const { entity, ownColumn } = this.riskLinkSide(kind);
    const existing: any[] = await manager.find<any>(entity, {
      where: { versionId: row.versionId, [ownColumn]: row.code },
    });
    const have = new Set(existing.map((l) => l.riskCode));
    const want = new Set(riskCodes);

    const remove = [...have].filter((c) => !want.has(c));
    if (remove.length > 0) {
      await manager.delete(entity, {
        versionId: row.versionId,
        [ownColumn]: row.code,
        riskCode: In(remove),
      });
    }

    for (const riskCode of riskCodes.filter((c) => !have.has(c))) {
      let sortOrder: number | undefined;
      if (kind === "indicator") {
        // Appended to the risk's indicator list, so it never reshuffles an order the
        // registry has already arranged.
        const siblings = await manager.find(RiskProfileRiskIndicatorLink, {
          where: { versionId: row.versionId, riskCode },
        });
        sortOrder = siblings.reduce((max, l) => Math.max(max, l.sortOrder), -1) + 1;
      }
      await manager.insert(entity, {
        templateId: row.templateId,
        versionId: row.versionId,
        riskCode,
        [ownColumn]: row.code,
        ...(sortOrder === undefined ? {} : { sortOrder }),
        createdTime: new Date().getTime(),
        createdBy: actor,
      } as any);
    }
  }

  private cleanMeansOfVerification(values?: string[]): string[] | undefined {
    if (values === undefined) return undefined;
    const cleaned = Array.from(
      new Set(values.map((v) => v?.trim()).filter((v) => !!v))
    );
    if (cleaned.length > MAX_MEANS_OF_VERIFICATION) {
      throw this.err(
        "tooManyMeansOfVerification",
        [MAX_MEANS_OF_VERIFICATION],
        HttpStatus.BAD_REQUEST
      );
    }
    return cleaned;
  }

  private actor(user: User): string {
    return user?.name ?? user?.id?.toString();
  }

  // ---------------------------------------------------------------- links

  // Both link replacements are full rewrites inside the caller's transaction, never
  // incremental patches: the editor always submits the complete list, and a rewrite is
  // idempotent where a per-row patch races.
  private async replaceMeasureLinks(
    manager: EntityManager,
    row: { templateId: string; versionId: string; code: string },
    measureCodes: string[],
    actor: string
  ): Promise<void> {
    await manager.delete(RiskProfileRiskMeasureLink, {
      versionId: row.versionId,
      riskCode: row.code,
    });
    if (measureCodes.length === 0) return;
    await manager.insert(
      RiskProfileRiskMeasureLink,
      measureCodes.map((measureCode) => ({
        templateId: row.templateId,
        versionId: row.versionId,
        riskCode: row.code,
        measureCode,
        createdTime: new Date().getTime(),
        createdBy: actor,
      }))
    );
  }

  private async replaceIndicatorLinks(
    manager: EntityManager,
    row: { templateId: string; versionId: string; code: string },
    indicatorCodes: string[],
    actor: string
  ): Promise<void> {
    await manager.delete(RiskProfileRiskIndicatorLink, {
      versionId: row.versionId,
      riskCode: row.code,
    });
    if (indicatorCodes.length === 0) return;
    // Array position is the order, written to sortOrder - this is what the drag-reorder
    // control in the risk dialog ultimately persists.
    await manager.insert(
      RiskProfileRiskIndicatorLink,
      indicatorCodes.map((indicatorCode, index) => ({
        templateId: row.templateId,
        versionId: row.versionId,
        riskCode: row.code,
        indicatorCode,
        sortOrder: index,
        createdTime: new Date().getTime(),
        createdBy: actor,
      }))
    );
  }

  // ---------------------------------------------------------------- reads

  async query(
    kind: string,
    dto: RiskProfileItemQueryDto,
    abilityCondition: string
  ): Promise<DataListResponseDto> {
    const resolved = this.kindOrThrow(kind);
    const table = KINDS[resolved].table;
    const skip = dto.size * dto.page - dto.size;

    const qb = this.repoFor(resolved).createQueryBuilder(table);

    const where = this.helperService.generateWhereClause(
      dto,
      this.helperService.parseMongoQueryToSQLWithTable(table, abilityCondition),
      this.repoFor(resolved).metadata,
      table
    );
    // Parenthesised: generateWhereClause returns a bare "a or b" for a filterOr search, and
    // AND binds tighter than OR, so unwrapped the version condition below could attach to
    // only the last term and rows from other versions would match the search.
    if (where[0]) qb.where(`(${where[0]})`, where[1]);

    // Scoped to one version always, and to active items unless the editor's "Show
    // archived" toggle is on. Bound parameters rather than interpolation, so neither can
    // interact with the client-supplied filter SQL above.
    qb.andWhere(`"${table}"."versionId" = :versionId`, { versionId: dto.versionId });
    if (!dto.includeArchived) {
      qb.andWhere(`"${table}"."status" = :itemStatus`, {
        itemStatus: RiskProfileItemStatus.ACTIVE,
      });
    }

    // The risk an item is linked to is a row in a link table, not a column on the item,
    // so filtering by it is an EXISTS over that table. Which table depends on the kind:
    // an indicator is suggested for a risk, a measure is attached to one. Bound
    // parameters throughout, and the codes are pattern-validated on the DTO, so neither
    // can reach the SQL as anything but a code.
    if (dto?.linkedRiskCode) {
      if (resolved !== "indicator" && resolved !== "measure") {
        throw this.err(
          "cannotFilterByRisk",
          [KINDS[resolved].label],
          HttpStatus.BAD_REQUEST
        );
      }
      const [linkTable, ownColumn] =
        resolved === "indicator"
          ? ["risk_profile_risk_indicator_link", "indicatorCode"]
          : ["risk_profile_risk_measure_link", "measureCode"];
      qb.andWhere(
        `EXISTS (SELECT 1 FROM "${linkTable}" "rl"
            WHERE "rl"."versionId" = "${table}"."versionId"
              AND "rl"."${ownColumn}" = "${table}"."code"
              AND "rl"."riskCode" = :linkedRiskCode)`,
        { linkedRiskCode: dto.linkedRiskCode }
      );
    }

    // Belonging to an activity means something different per kind, so the two cases are
    // genuinely different SQL rather than one query with a switch in it.
    if (dto?.linkedActivityCode) {
      if (resolved === "risk") {
        // A risk names its activity on the row - exactly one, always set.
        qb.andWhere(`"${table}"."activityCode" = :linkedActivityCode`, {
          linkedActivityCode: dto.linkedActivityCode,
        });
      } else if (resolved === "measure") {
        // A measure reaches an activity only through the risks it addresses, so this is
        // two hops: measure -> link -> risk -> the risk's activity. Archived risks count
        // as a path: the measure is still attached to them, and hiding it here would
        // make the filter disagree with the Linked Risks column beside it.
        qb.andWhere(
          `EXISTS (SELECT 1 FROM "risk_profile_risk_measure_link" "al"
            JOIN "risk_profile_risk" "ar"
              ON "ar"."versionId" = "al"."versionId"
             AND "ar"."code" = "al"."riskCode"
            WHERE "al"."versionId" = "${table}"."versionId"
              AND "al"."measureCode" = "${table}"."code"
              AND "ar"."activityCode" = :linkedActivityCode)`,
          { linkedActivityCode: dto.linkedActivityCode }
        );
      } else {
        throw this.err(
          "cannotFilterByActivity",
          [KINDS[resolved].label],
          HttpStatus.BAD_REQUEST
        );
      }
    }

    // sesStandards is an enum array, so this is membership rather than equality. The
    // value is enum-validated on the DTO and bound, and the cast is needed because the
    // array's element type is the Postgres enum, not text.
    if (dto?.sesStandard) {
      if (resolved !== "risk") {
        throw this.err(
          "cannotFilterBySesStandard",
          [KINDS[resolved].label],
          HttpStatus.BAD_REQUEST
        );
      }
      qb.andWhere(`:sesStandard = ANY("${table}"."sesStandards"::text[])`, {
        sesStandard: dto.sesStandard,
      });
    }

    if (dto?.sort?.key) {
      if (!SORTABLE[resolved].includes(dto.sort.key)) {
        throw this.err(
          "cannotSortBy",
          [dto.sort.key, KINDS[resolved].label],
          HttpStatus.BAD_REQUEST
        );
      }
      // An activity's risk count is derived, so there is no column to order by. Sorting
      // by it puts the count in the SELECT as a correlated subquery and orders by that
      // alias - named bare, because the alias belongs to the query, not to the table.
      // Added only when asked for, so every other activity query stays one subquery per
      // row cheaper. attachRiskCounts() states the same rule for the number displayed.
      if (dto.sort.key === "riskCount") {
        qb.addSelect(
          `(SELECT COUNT(*) FROM "risk_profile_risk" "rc"
              WHERE "rc"."versionId" = "${table}"."versionId"
                AND "rc"."activityCode" = "${table}"."code"
                AND "rc"."status" = :riskCountStatus)`,
          "riskCount"
        ).setParameter("riskCountStatus", RiskProfileItemStatus.ACTIVE);
      }

      qb.orderBy(
        dto.sort.key === "riskCount"
          ? `"riskCount"`
          : `"${table}".${this.helperService.generateSortCol(dto.sort.key)}`,
        dto.sort.order === "DESC" ? "DESC" : "ASC"
      );
    } else {
      qb.orderBy(`"${table}"."sortOrder"`, "ASC").addOrderBy(
        `"${table}"."codeSeq"`,
        "ASC"
      );
    }

    const resp = await qb.offset(skip).limit(dto.size).getManyAndCount();
    const rows = resp.length > 0 ? resp[0] : undefined;

    // Both lists show the risk/indicator link, read from opposite ends: a risk lists the
    // indicators suggested for it, an indicator lists the risks it is suggested for. The
    // links travel with the page the way they travel with a single risk in get(). One
    // query for the whole page rather than one per row, and only for the page in hand.
    const hydrated = rows?.length
      ? resolved === "activity"
        ? await this.attachRiskCounts(dto.versionId, rows)
        : resolved === "risk"
        ? await this.attachMeasureLinkCodes(
            dto.versionId,
            await this.attachLinkedCodes(dto.versionId, rows, "risk"),
            "risk"
          )
        : resolved === "indicator"
        ? await this.attachLinkedCodes(dto.versionId, rows, "indicator")
        : resolved === "measure"
        ? await this.attachMeasureLinkCodes(dto.versionId, rows, "measure")
        : rows
      : rows;

    return new DataListResponseDto(
      hydrated,
      resp.length > 1 ? resp[1] : undefined
    );
  }

  // How many active risks each activity on the page carries. Derived rather than stored,
  // so it is counted here instead of read off the row - the same rule the riskCount sort
  // expresses in SQL, over the page in hand rather than the whole version.
  private async attachRiskCounts(versionId: string, rows: any[]): Promise<any[]> {
    const risks = await this.riskRepo.find({
      where: {
        versionId,
        status: RiskProfileItemStatus.ACTIVE,
        activityCode: In(rows.map((r) => r.code)),
      },
    });

    const counts = new Map<string, number>();
    for (const risk of risks) {
      counts.set(risk.activityCode, (counts.get(risk.activityCode) ?? 0) + 1);
    }

    return rows.map((row) => ({ ...row, riskCount: counts.get(row.code) ?? 0 }));
  }

  // The risk/measure link, read from either end: a risk lists the measures attached to
  // it, a measure lists the risks it is linked to. The link table carries no order, so
  // both sort by code - the same way get() returns a risk's measures.
  private async attachMeasureLinkCodes(
    versionId: string,
    rows: any[],
    from: "risk" | "measure"
  ): Promise<any[]> {
    const ownColumn = from === "risk" ? "riskCode" : "measureCode";
    const otherColumn = from === "risk" ? "measureCode" : "riskCode";
    const field = from === "risk" ? "measureCodes" : "riskCodes";

    const links = await this.riskRepo.manager.find(RiskProfileRiskMeasureLink, {
      where: {
        versionId,
        [ownColumn]: In(rows.map((r) => r.code)),
      },
    });

    const grouped = new Map<string, string[]>();
    for (const link of links) {
      const key = link[ownColumn];
      const list = grouped.get(key) ?? [];
      list.push(link[otherColumn]);
      grouped.set(key, list);
    }

    return rows.map((row) => ({
      ...row,
      [field]: (grouped.get(row.code) ?? []).sort((a, b) => a.localeCompare(b)),
    }));
  }

  // `from` names the end of the link the rows are on: risk rows come back carrying
  // `indicatorCodes`, indicator rows carrying `riskCodes`.
  private async attachLinkedCodes(
    versionId: string,
    rows: any[],
    from: "risk" | "indicator"
  ): Promise<any[]> {
    const ownColumn = from === "risk" ? "riskCode" : "indicatorCode";
    const otherColumn = from === "risk" ? "indicatorCode" : "riskCode";
    const field = from === "risk" ? "indicatorCodes" : "riskCodes";

    const links = await this.riskRepo.manager.find(RiskProfileRiskIndicatorLink, {
      where: {
        versionId,
        [ownColumn]: In(rows.map((r) => r.code)),
      },
    });

    const grouped = new Map<string, { code: string; sortOrder: number }[]>();
    for (const link of links) {
      const key = link[ownColumn];
      const list = grouped.get(key) ?? [];
      list.push({ code: link[otherColumn], sortOrder: link.sortOrder });
      grouped.set(key, list);
    }

    return rows.map((row) => {
      const list = grouped.get(row.code) ?? [];
      // Read from the risk end, sortOrder is the author's chosen indicator order and is
      // meaningful. Read from the indicator end it is an ordering within each separate
      // risk, so it says nothing across risks - those sort by code instead.
      const sorted =
        from === "risk"
          ? list.sort((a, b) => a.sortOrder - b.sortOrder)
          : list.sort((a, b) => a.code.localeCompare(b.code));
      return { ...row, [field]: sorted.map((l) => l.code) };
    });
  }

  async get(kind: string, id: string): Promise<DataResponseDto> {
    const resolved = this.kindOrThrow(kind);
    const row = await this.repoFor(resolved).findOne({ where: { id } });
    if (!row) {
      throw this.err("itemNotFound", [KINDS[resolved].label, id], HttpStatus.NOT_FOUND);
    }

    // A risk is never useful without its links - the edit dialog needs them to populate
    // its two pickers - so they travel with it.
    if (resolved === "risk") {
      const manager = this.riskRepo.manager;
      const [measureLinks, indicatorLinks] = await Promise.all([
        manager.find(RiskProfileRiskMeasureLink, {
          where: { versionId: row.versionId, riskCode: row.code },
        }),
        manager.find(RiskProfileRiskIndicatorLink, {
          where: { versionId: row.versionId, riskCode: row.code },
        }),
      ]);
      return new DataResponseDto(HttpStatus.OK, {
        ...row,
        measureCodes: measureLinks.map((l) => l.measureCode).sort(),
        indicatorCodes: indicatorLinks
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((l) => l.indicatorCode),
      });
    }

    return new DataResponseDto(HttpStatus.OK, row);
  }

  // One call feeding every dialog's pickers. Active items only: an archived item must not
  // be offered as a new reference, even though existing references to it survive.
  async getOptions(versionId: string): Promise<DataResponseDto> {
    const manager = this.riskRepo.manager;
    const load = async (kind: RiskProfileItemKind) => {
      const rows: any[] = await manager.find<any>(KINDS[kind].entity, {
        where: { versionId, status: RiskProfileItemStatus.ACTIVE },
        order: { sortOrder: "ASC", codeSeq: "ASC" },
        take: MAX_OPTIONS,
      });
      return rows.map((r) => ({
        code: r.code,
        description: r.description,
        ...(kind === "indicator"
          ? {
              unit: r.unit,
              target: r.target,
              type: r.type,
              criteria: r.criteria,
              sexDisaggregated: r.sexDisaggregated,
              dataSourceHint: r.dataSourceHint,
            }
          : {}),
        ...(kind === "risk" ? { activityCode: r.activityCode } : {}),
        // What the activity pickers label an option with - without this they read
        // "A1 · undefined".
        ...(kind === "activity" ? { name: r.name } : {}),
      }));
    };

    const [activities, risks, measures, indicators] = await Promise.all([
      load("activity"),
      load("risk"),
      load("measure"),
      load("indicator"),
    ]);
    return new DataResponseDto(HttpStatus.OK, {
      versionId,
      activities,
      risks,
      measures,
      indicators,
    });
  }

  // ---------------------------------------------------------------- create

  // Shared create path. Validation runs BEFORE nextCode, so a rejected create never burns
  // a code - codes are a monotonic high-water mark and a gap in them is permanent.
  private async createItem(
    kind: RiskProfileItemKind,
    templateId: string,
    description: string,
    sortOrder: number | undefined,
    user: User,
    validate?: (manager: EntityManager, versionId: string) => Promise<void>,
    extraFields?: (manager: EntityManager, versionId: string) => Promise<any>,
    afterSave?: (manager: EntityManager, row: any) => Promise<void>
  ): Promise<DataResponseDto> {
    this.templateService.assertCanManage(user);

    const now = new Date().getTime();
    const actor = this.actor(user);

    const saved = await this.repoFor(kind).manager.transaction(async (manager) => {
      const { version } = await this.templateService.resolveDraftOrThrow(
        templateId,
        manager
      );

      if (validate) await validate(manager, version.versionId);
      const extra = extraFields ? await extraFields(manager, version.versionId) : {};

      const { code, codeSeq } = await this.templateService.nextCode(
        manager,
        templateId,
        KINDS[kind].type
      );

      const row = await manager.save(KINDS[kind].entity, {
        templateId,
        versionId: version.versionId,
        code,
        codeSeq,
        description: description.trim(),
        sortOrder: sortOrder ?? codeSeq,
        status: RiskProfileItemStatus.ACTIVE,
        revisedInVersion: version.versionNumber,
        createdTime: now,
        createdBy: actor,
        updatedTime: now,
        updatedBy: actor,
        ...extra,
      });

      if (afterSave) await afterSave(manager, row);
      await this.templateService.touchVersion(manager, version.versionId, user);
      return row;
    });

    return new DataResponseDto(HttpStatus.CREATED, saved);
  }

  async createActivity(
    dto: RiskProfileActivityCreateDto,
    user: User
  ): Promise<DataResponseDto> {
    return this.createItem(
      "activity",
      dto.templateId,
      dto.description,
      dto.sortOrder,
      user,
      undefined,
      async () => ({ name: dto.name.trim() })
    );
  }

  async createMeasure(
    dto: RiskProfileMeasureCreateDto,
    user: User
  ): Promise<DataResponseDto> {
    let riskCodes: string[] = [];
    const actor = this.actor(user);
    return this.createItem(
      "measure",
      dto.templateId,
      dto.description,
      dto.sortOrder,
      user,
      async (manager, versionId) => {
        riskCodes = await this.validateRiskCodes(
          manager,
          versionId,
          "measure",
          undefined,
          dto.riskCodes ?? []
        );
      },
      undefined,
      (manager, row) => this.writeRiskLinks(manager, "measure", row, riskCodes, actor)
    );
  }

  async createIndicator(
    dto: RiskProfileIndicatorCreateDto,
    user: User
  ): Promise<DataResponseDto> {
    const meansOfVerification = this.cleanMeansOfVerification(dto.meansOfVerification);
    let riskCodes: string[] = [];
    const actor = this.actor(user);
    return this.createItem(
      "indicator",
      dto.templateId,
      dto.description,
      dto.sortOrder,
      user,
      async (manager, versionId) => {
        riskCodes = await this.validateRiskCodes(
          manager,
          versionId,
          "indicator",
          undefined,
          dto.riskCodes ?? []
        );
      },
      async () => ({
        unit: dto.unit,
        target: dto.target?.trim() ?? null,
        meansOfVerification: meansOfVerification ?? [],
        type: dto.type,
        criteria: {
          fail: dto.criteria.fail.trim(),
          ...(dto.criteria.needsWork ? { needsWork: dto.criteria.needsWork.trim() } : {}),
          pass: dto.criteria.pass.trim(),
        },
        sexDisaggregated: dto.sexDisaggregated ?? false,
        dataSourceHint: dto.dataSourceHint?.trim() ?? null,
      }),
      (manager, row) => this.writeRiskLinks(manager, "indicator", row, riskCodes, actor)
    );
  }

  async createRisk(dto: RiskProfileRiskCreateDto, user: User): Promise<DataResponseDto> {
    let measureCodes: string[] = [];
    let indicatorCodes: string[] = [];
    const actor = this.actor(user);

    return this.createItem(
      "risk",
      dto.templateId,
      dto.description,
      dto.sortOrder,
      user,
      async (manager, versionId) => {
        await this.assertCodesExist(manager, versionId, "activity", [dto.activityCode]);
        measureCodes = await this.assertCodesExist(
          manager,
          versionId,
          "measure",
          dto.measureCodes ?? []
        );
        // Not de-duplicated through a Set that would lose the order: assertCodesExist
        // preserves first-seen order, which is the order the links are written in.
        indicatorCodes = await this.assertCodesExist(
          manager,
          versionId,
          "indicator",
          dto.indicatorCodes ?? []
        );
      },
      async () => ({
        activityCode: dto.activityCode.trim(),
        sesStandards: Array.from(new Set(dto.sesStandards)),
      }),
      async (manager, row) => {
        await this.replaceMeasureLinks(manager, row, measureCodes, actor);
        await this.replaceIndicatorLinks(manager, row, indicatorCodes, actor);
      }
    );
  }

  // ---------------------------------------------------------------- update

  private async updateItem(
    kind: RiskProfileItemKind,
    id: string,
    description: string,
    sortOrder: number | undefined,
    user: User,
    extraFields?: (manager: EntityManager, row: any, versionId: string) => Promise<any>,
    afterUpdate?: (manager: EntityManager, row: any) => Promise<void>
  ): Promise<DataResponseDto> {
    this.templateService.assertCanManage(user);

    const now = new Date().getTime();
    const actor = this.actor(user);

    const updated = await this.repoFor(kind).manager.transaction(async (manager) => {
      const { row, version } = await this.resolveWritableItem(manager, kind, id);
      const extra = extraFields
        ? await extraFields(manager, row, version.versionId)
        : {};

      await manager.update(KINDS[kind].entity, id, {
        description: description.trim(),
        ...(sortOrder === undefined ? {} : { sortOrder }),
        // Stamped on every edit: this is the field the publish diff reads to decide that
        // an item was revised in this version rather than merely carried across.
        revisedInVersion: version.versionNumber,
        updatedTime: now,
        updatedBy: actor,
        ...extra,
      });

      if (afterUpdate) await afterUpdate(manager, row);
      await this.templateService.touchVersion(manager, version.versionId, user);
      return manager.findOne(KINDS[kind].entity, { where: { id } });
    });

    return new DataResponseDto(HttpStatus.OK, updated);
  }

  async updateActivity(
    dto: RiskProfileActivityUpdateDto,
    user: User
  ): Promise<DataResponseDto> {
    return this.updateItem(
      "activity",
      dto.id,
      dto.description,
      dto.sortOrder,
      user,
      async () => ({ name: dto.name.trim() })
    );
  }

  async updateMeasure(
    dto: RiskProfileMeasureUpdateDto,
    user: User
  ): Promise<DataResponseDto> {
    let riskCodes: string[] | undefined;
    const actor = this.actor(user);
    return this.updateItem(
      "measure",
      dto.id,
      dto.description,
      dto.sortOrder,
      user,
      async (manager, row, versionId) => {
        // Omitted means "leave the links as they are"; an empty array detaches all.
        if (dto.riskCodes !== undefined) {
          riskCodes = await this.validateRiskCodes(
            manager,
            versionId,
            "measure",
            row.code,
            dto.riskCodes
          );
        }
        return {};
      },
      async (manager, row) => {
        if (riskCodes !== undefined) {
          await this.writeRiskLinks(manager, "measure", row, riskCodes, actor);
        }
      }
    );
  }

  async updateIndicator(
    dto: RiskProfileIndicatorUpdateDto,
    user: User
  ): Promise<DataResponseDto> {
    const meansOfVerification = this.cleanMeansOfVerification(dto.meansOfVerification);
    let riskCodes: string[] | undefined;
    const actor = this.actor(user);
    return this.updateItem(
      "indicator",
      dto.id,
      dto.description,
      dto.sortOrder,
      user,
      async (manager, row, versionId) => {
        if (dto.riskCodes !== undefined) {
          riskCodes = await this.validateRiskCodes(
            manager,
            versionId,
            "indicator",
            row.code,
            dto.riskCodes
          );
        }
        return {
          unit: dto.unit,
          target: dto.target?.trim() ?? null,
          ...(meansOfVerification === undefined ? {} : { meansOfVerification }),
          type: dto.type,
          criteria: {
            fail: dto.criteria.fail.trim(),
            ...(dto.criteria.needsWork
              ? { needsWork: dto.criteria.needsWork.trim() }
              : {}),
            pass: dto.criteria.pass.trim(),
          },
          sexDisaggregated: dto.sexDisaggregated ?? false,
          dataSourceHint: dto.dataSourceHint?.trim() ?? null,
        };
      },
      async (manager, row) => {
        if (riskCodes !== undefined) {
          await this.writeRiskLinks(manager, "indicator", row, riskCodes, actor);
        }
      }
    );
  }

  async updateRisk(dto: RiskProfileRiskUpdateDto, user: User): Promise<DataResponseDto> {
    let measureCodes: string[] | undefined;
    let indicatorCodes: string[] | undefined;
    const actor = this.actor(user);

    return this.updateItem(
      "risk",
      dto.id,
      dto.description,
      dto.sortOrder,
      user,
      async (manager, row, versionId) => {
        await this.assertCodesExist(manager, versionId, "activity", [dto.activityCode]);
        // A link to a measure or indicator that has since been archived survives, and the
        // editor submits the full list back with it still in. Only codes being ADDED by
        // this edit must be active; one already linked is kept as it is, otherwise any
        // risk with an archived link could never be saved again.
        if (dto.measureCodes !== undefined) {
          const linked = await manager.find(RiskProfileRiskMeasureLink, {
            where: { versionId, riskCode: row.code },
          });
          measureCodes = await this.assertAddedCodesActive(
            manager,
            versionId,
            "measure",
            dto.measureCodes,
            new Set(linked.map((l) => l.measureCode))
          );
        }
        if (dto.indicatorCodes !== undefined) {
          const linked = await manager.find(RiskProfileRiskIndicatorLink, {
            where: { versionId, riskCode: row.code },
          });
          indicatorCodes = await this.assertAddedCodesActive(
            manager,
            versionId,
            "indicator",
            dto.indicatorCodes,
            new Set(linked.map((l) => l.indicatorCode))
          );
        }
        return {
          activityCode: dto.activityCode.trim(),
          sesStandards: Array.from(new Set(dto.sesStandards)),
        };
      },
      async (manager, row) => {
        // Omitted means "leave the links as they are"; an empty array means "clear them".
        if (measureCodes !== undefined) {
          await this.replaceMeasureLinks(manager, row, measureCodes, actor);
        }
        if (indicatorCodes !== undefined) {
          await this.replaceIndicatorLinks(manager, row, indicatorCodes, actor);
        }
      }
    );
  }

  // ---------------------------------------------------------------- archive

  async archive(dto: RiskProfileItemArchiveDto, user: User): Promise<DataResponseDto> {
    const kind = this.kindOrThrow(dto.kind);
    this.templateService.assertCanManage(user);

    if (!dto.reason || dto.reason.trim().length === 0) {
      throw this.err("archiveReasonRequired", [KINDS[kind].label], HttpStatus.BAD_REQUEST);
    }

    const now = new Date().getTime();
    const actor = this.actor(user);

    const archived = await this.repoFor(kind).manager.transaction(async (manager) => {
      const { row, version } = await this.resolveWritableItem(manager, kind, dto.id);

      if (row.status === RiskProfileItemStatus.ARCHIVED) {
        throw this.err(
          "alreadyArchived",
          [KINDS[kind].label, row.code],
          HttpStatus.BAD_REQUEST
        );
      }

      // An activity is the parent of its risks, and a silent cascade here is a bug nobody
      // notices until publish - so this is refused, naming the risks to deal with first.
      //
      // Archiving the LAST RISK on an activity is deliberately NOT refused: that would
      // deadlock, since the activity itself cannot be archived while a risk on it is
      // active. It surfaces as an activityWithoutRisks warning on the publish preview.
      if (kind === "activity") {
        const blocking: RiskProfileRisk[] = await manager.find(RiskProfileRisk, {
          where: {
            versionId: version.versionId,
            activityCode: row.code,
            status: RiskProfileItemStatus.ACTIVE,
          },
        });
        if (blocking.length > 0) {
          throw this.err(
            "activityHasRisks",
            [row.code, blocking.map((r) => r.code).join(", ")],
            HttpStatus.BAD_REQUEST
          );
        }
      }

      // Note what is NOT done here: a measure's or indicator's link rows are left in
      // place. The risk keeps showing it as an archived chip, un-archiving restores the
      // relationship exactly, and the project-facing reads drop links whose target is
      // archived instead.
      await manager.update(KINDS[kind].entity, dto.id, {
        status: RiskProfileItemStatus.ARCHIVED,
        archiveReason: dto.reason.trim(),
        archivedBy: actor,
        archivedTime: now,
        revisedInVersion: version.versionNumber,
        updatedTime: now,
        updatedBy: actor,
      });

      await this.templateService.touchVersion(manager, version.versionId, user);
      return manager.findOne(KINDS[kind].entity, { where: { id: dto.id } });
    });

    return new DataResponseDto(HttpStatus.OK, archived);
  }

  // The undo behind the editor's "Show archived" toggle, available for as long as the
  // draft is open.
  async unarchive(dto: RiskProfileItemIdDto, user: User): Promise<DataResponseDto> {
    const kind = this.kindOrThrow(dto.kind);
    this.templateService.assertCanManage(user);

    const now = new Date().getTime();
    const actor = this.actor(user);

    const restored = await this.repoFor(kind).manager.transaction(async (manager) => {
      const { row, version } = await this.resolveWritableItem(manager, kind, dto.id);

      if (row.status !== RiskProfileItemStatus.ARCHIVED) {
        throw this.err(
          "notArchived",
          [KINDS[kind].label, row.code],
          HttpStatus.BAD_REQUEST
        );
      }

      // A restored risk would otherwise point at an archived activity - the one state the
      // create and update paths refuse to produce.
      if (kind === "risk") {
        await this.assertCodesExist(manager, version.versionId, "activity", [
          row.activityCode,
        ]);
      }

      await manager.update(KINDS[kind].entity, dto.id, {
        status: RiskProfileItemStatus.ACTIVE,
        archiveReason: null,
        archivedBy: null,
        archivedTime: null,
        revisedInVersion: version.versionNumber,
        updatedTime: now,
        updatedBy: actor,
      });

      await this.templateService.touchVersion(manager, version.versionId, user);
      return manager.findOne(KINDS[kind].entity, { where: { id: dto.id } });
    });

    return new DataResponseDto(HttpStatus.OK, restored);
  }

  // ---------------------------------------------------------------- indicator order

  // Full-list replace, which is both the reorder and the set operation. Per-row sortOrder
  // patches race each other and leave gaps; this is idempotent, so the drag control can
  // submit as often as it likes.
  async setIndicatorOrder(
    dto: RiskProfileIndicatorOrderDto,
    user: User
  ): Promise<DataResponseDto> {
    this.templateService.assertCanManage(user);
    const actor = this.actor(user);

    const links = await this.riskRepo.manager.transaction(async (manager) => {
      const { row, version } = await this.resolveWritableItem(manager, "risk", dto.riskId);
      // Reordering must not be blocked by an indicator that is archived but still linked.
      const linked = await manager.find(RiskProfileRiskIndicatorLink, {
        where: { versionId: version.versionId, riskCode: row.code },
      });
      const codes = await this.assertAddedCodesActive(
        manager,
        version.versionId,
        "indicator",
        dto.indicatorCodes,
        new Set(linked.map((l) => l.indicatorCode))
      );

      await this.replaceIndicatorLinks(manager, row, codes, actor);
      await this.templateService.touchVersion(manager, version.versionId, user);

      return manager.find(RiskProfileRiskIndicatorLink, {
        where: { versionId: version.versionId, riskCode: row.code },
        order: { sortOrder: "ASC" },
      });
    });

    return new DataResponseDto(HttpStatus.OK, {
      riskId: dto.riskId,
      indicatorCodes: links.map((l) => l.indicatorCode),
    });
  }
}
