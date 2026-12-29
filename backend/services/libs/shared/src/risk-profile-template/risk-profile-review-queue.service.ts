import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";

import { RiskProfileReviewQueueEntry } from "../entities/risk.profile.review.queue.entry.entity";
import { RiskProfileTemplate } from "../entities/risk.profile.template.entity";
import { RiskProfileRisk } from "../entities/risk.profile.risk.entity";
import { User } from "../entities/user.entity";

import { RiskProfileItemType, RiskProfileReviewStatus } from "../enum/risk.profile.enum";
import { SesStandard } from "../enum/ses.standard.enum";

import { DataListResponseDto } from "../dto/data.list.response";
import { DataResponseDto } from "../dto/data.response.dto";
import {
  RiskProfileReviewAddDto,
  RiskProfileReviewQueueEnqueueDto,
  RiskProfileReviewQueueQueryDto,
  RiskProfileReviewRejectDto,
} from "../dto/risk.profile.review.queue.dto";
import {
  ACTIVITY_DESCRIPTION_MAX_LENGTH,
  ITEM_DESCRIPTION_MAX_LENGTH,
} from "../dto/risk.profile.item.write.dto";

import { HelperService } from "../util/helpers.service";
import { RiskProfileTemplateService } from "./risk-profile-template.service";
import { RiskProfileItemService } from "./risk-profile-item.service";

const TABLE = "risk_profile_review_queue_entry";

// Columns a client may sort the queue by. The key is interpolated into ORDER BY, so an
// unchecked one is attacker-controlled SQL.
const SORTABLE = [
  "submittedText",
  "projectRefId",
  "pinnedVersionNumber",
  "submittedBy",
  "submittedTime",
  "status",
];

// The registry's inbox for the free-text "Other" entries developers type into their
// project risk registers.
//
// In step 1 this is read-and-decide only: there is NO producer. The project-side risk
// register (step 2) will call enqueue() from inside its own report-submit transaction,
// which is why enqueue takes an optional EntityManager.
@Injectable()
export class RiskProfileReviewQueueService {
  constructor(
    @InjectRepository(RiskProfileReviewQueueEntry)
    private entryRepo: Repository<RiskProfileReviewQueueEntry>,
    private readonly templateService: RiskProfileTemplateService,
    private readonly itemService: RiskProfileItemService,
    private readonly helperService: HelperService
  ) {}

  private err(key: string, args: any[], status: HttpStatus): HttpException {
    return new HttpException(
      this.helperService.formatReqMessagesString(`riskProfileTemplate.${key}`, args),
      status
    );
  }

  // ---------------------------------------------------------------- producer API

  // Called by step 2 from inside its own transaction, so that a queued entry and the
  // report that raised it commit or roll back together.
  //
  // A repeated sourceKey is SUCCESS, not an error: the producer re-runs on every re-save
  // of a report, and without this the queue would fill with duplicates of the same
  // sentence within days of step 2 shipping.
  public async enqueue(
    dto: RiskProfileReviewQueueEnqueueDto,
    manager?: EntityManager
  ): Promise<RiskProfileReviewQueueEntry | undefined> {
    const m = manager ?? this.entryRepo.manager;

    if (dto.sourceKey) {
      const existing = await m.findOne(RiskProfileReviewQueueEntry, {
        where: { sourceKey: dto.sourceKey },
      });
      if (existing) return existing;
    }

    // Resolved here rather than required of the producer, and left null when the sector
    // has no template yet so the entry is still captured instead of dropped.
    const template = await m.findOne(RiskProfileTemplate, {
      where: { sector: dto.sector },
    });

    return m.save(RiskProfileReviewQueueEntry, {
      ...dto,
      templateId: template?.templateId ?? null,
      status: RiskProfileReviewStatus.PENDING,
      submittedTime: new Date().getTime(),
    });
  }

  // ---------------------------------------------------------------- reads

  async query(
    query: RiskProfileReviewQueueQueryDto,
    abilityCondition: string
  ): Promise<DataListResponseDto> {
    const skip = query.size * query.page - query.size;
    const qb = this.entryRepo.createQueryBuilder(TABLE);

    const where = this.helperService.generateWhereClause(
      query,
      this.helperService.parseMongoQueryToSQLWithTable(TABLE, abilityCondition),
      this.entryRepo.metadata,
      TABLE
    );
    if (where[0]) qb.where(...where);

    if (query.templateId) {
      qb.andWhere(`"${TABLE}"."templateId" = :templateId`, {
        templateId: query.templateId,
      });
    }
    // Decided entries are kept as the audit trail of what the registry did with each
    // submission, so "pending only" is a default rather than the only option.
    if (query.pendingOnly !== false) {
      qb.andWhere(`"${TABLE}"."status" = :pending`, {
        pending: RiskProfileReviewStatus.PENDING,
      });
    }

    if (query?.sort?.key) {
      if (!SORTABLE.includes(query.sort.key)) {
        throw this.err("cannotSortBy", [query.sort.key, "Review entry"], HttpStatus.BAD_REQUEST);
      }
      qb.orderBy(
        `"${TABLE}".${this.helperService.generateSortCol(query.sort.key)}`,
        query.sort.order === "DESC" ? "DESC" : "ASC"
      );
    } else {
      qb.orderBy(`"${TABLE}"."submittedTime"`, "DESC");
    }

    const resp = await qb.offset(skip).limit(query.size).getManyAndCount();
    return new DataListResponseDto(
      resp.length > 0 ? resp[0] : undefined,
      resp.length > 1 ? resp[1] : undefined
    );
  }

  async get(entryId: string): Promise<DataResponseDto> {
    const entry = await this.entryRepo.findOne({ where: { entryId } });
    if (!entry) {
      throw this.err("reviewEntryNotFound", [entryId], HttpStatus.NOT_FOUND);
    }
    return new DataResponseDto(HttpStatus.OK, entry);
  }

  // Drives the badge on the Review Queue tab.
  async pendingCount(templateId?: string): Promise<DataResponseDto> {
    const count = await this.entryRepo.count({
      where: {
        status: RiskProfileReviewStatus.PENDING,
        ...(templateId ? { templateId } : {}),
      },
    });
    return new DataResponseDto(HttpStatus.OK, { pending: count });
  }

  // ---------------------------------------------------------------- decisions

  // Records a decision with ONE conditional UPDATE and checks `affected`.
  //
  // Not a read-then-write, and not a no-op "claim" either: the status has to actually
  // change in the same statement that tests it. Two reviewers double-clicking otherwise
  // both see Pending and both resolve the entry - the second overwriting the first's
  // decision.
  private async resolveIfPending(
    manager: EntityManager,
    entryId: string,
    patch: Record<string, any>
  ): Promise<RiskProfileReviewQueueEntry> {
    const resolved = await manager.update(
      RiskProfileReviewQueueEntry,
      { entryId, status: RiskProfileReviewStatus.PENDING },
      patch
    );
    if (!resolved.affected) {
      // Either it does not exist or someone else has already decided it. Tell those apart
      // so the reviewer is not sent looking for a missing row.
      const exists = await manager.findOne(RiskProfileReviewQueueEntry, {
        where: { entryId },
      });
      throw exists
        ? this.err("reviewEntryNotPending", [], HttpStatus.CONFLICT)
        : this.err("reviewEntryNotFound", [entryId], HttpStatus.NOT_FOUND);
    }
    return manager.findOne(RiskProfileReviewQueueEntry, { where: { entryId } });
  }

  // Folds a submitted entry into the open draft, creating a real item through the same
  // service the editor uses - so codes, validation and the draft-only rule are identical
  // whether an item was typed by the registry or accepted from a developer.
  async addToDraft(
    dto: RiskProfileReviewAddDto,
    user: User
  ): Promise<DataResponseDto> {
    this.templateService.assertCanManage(user);

    const entry = await this.entryRepo.findOne({ where: { entryId: dto.entryId } });
    if (!entry) {
      throw this.err("reviewEntryNotFound", [dto.entryId], HttpStatus.NOT_FOUND);
    }
    if (entry.status !== RiskProfileReviewStatus.PENDING) {
      throw this.err("reviewEntryNotPending", [], HttpStatus.CONFLICT);
    }
    if (!entry.templateId) {
      throw this.err(
        "templateNotFoundForSector",
        [entry.sector],
        HttpStatus.BAD_REQUEST
      );
    }

    // The UI turns this into "Create draft V8 first": an entry can only be folded into a
    // draft, never into a published version.
    const template = await this.templateService.getTemplateOrThrow(entry.templateId);
    if (!template.draftVersionId) {
      throw this.err("reviewNeedsDraft", [template.sector], HttpStatus.CONFLICT);
    }

    const created = await this.createItemFor(entry, dto, user);

    // Only after the item exists, so a failed create leaves the entry pending and
    // reviewable rather than marked Added with nothing to show for it.
    const resolved = await this.entryRepo.manager.transaction(async (manager) =>
      this.resolveIfPending(manager, entry.entryId, {
        status: RiskProfileReviewStatus.ADDED,
        resultingItemCode: created.data.code,
        resultingVersionId: created.data.versionId,
        reviewNote: dto.reviewNote ?? null,
        reviewedBy: user?.name ?? user?.id?.toString(),
        reviewedTime: new Date().getTime(),
      })
    );

    return new DataResponseDto(HttpStatus.OK, { entry: resolved, item: created.data });
  }

  private async createItemFor(
    entry: RiskProfileReviewQueueEntry,
    dto: RiskProfileReviewAddDto,
    user: User
  ): Promise<DataResponseDto> {
    // The item DTOs are bypassed here (the services are called directly), so their per-kind
    // description caps are applied by hand - otherwise a reviewed entry could land a
    // description longer than the editor itself would ever accept.
    const maxLength =
      entry.itemType === RiskProfileItemType.ACTIVITY
        ? ACTIVITY_DESCRIPTION_MAX_LENGTH
        : ITEM_DESCRIPTION_MAX_LENGTH;
    if ((dto.description ?? "").length > maxLength) {
      throw this.err("descriptionTooLong", [maxLength], HttpStatus.BAD_REQUEST);
    }

    const templateId = entry.templateId;
    const linkRisks = dto.linkToRiskCodes ?? entry.linkedToCodes ?? [];

    switch (entry.itemType) {
      case RiskProfileItemType.RISK:
        return this.itemService.createRisk(
          {
            templateId,
            description: dto.description,
            // The activity comes from the reviewer, falling back to what the developer
            // attached the entry to.
            activityCode:
              dto.activityCode ??
              (entry.linkedToType === RiskProfileItemType.ACTIVITY
                ? entry.linkedToCodes?.[0]
                : undefined),
            // The reviewer's choice, falling back to the standards the developer picked for
            // their own risk on the monitoring form.
            sesStandards: (dto.sesStandards ??
              entry.submittedSesStandards ??
              []) as SesStandard[],
            // Picked by the reviewer while adding: the entry itself never carries them.
            measureCodes: dto.measureCodes,
            indicatorCodes: dto.indicatorCodes,
          },
          user
        );

      case RiskProfileItemType.MEASURE: {
        const measure = await this.itemService.createMeasure(
          { templateId, description: dto.description },
          user
        );
        await this.linkToRisks(templateId, linkRisks, measure.data.code, "measure", user);
        return measure;
      }

      case RiskProfileItemType.INDICATOR: {
        // The queue entry never carries a rubric - a developer's "Other" submission is
        // just a sentence - so the reviewer must supply type and criteria here. Checked
        // before createIndicator rather than left to its DTO validation, so the error
        // names this entry rather than a generic "criteria should not be empty".
        if (!dto.type || !dto.criteria) {
          throw this.err(
            "indicatorRubricRequired",
            [entry.entryId],
            HttpStatus.BAD_REQUEST
          );
        }
        const indicator = await this.itemService.createIndicator(
          {
            templateId,
            description: dto.description,
            unit: dto.unit ?? (entry.submittedUnit as any),
            target: dto.target ?? entry.submittedTarget,
            meansOfVerification:
              dto.meansOfVerification ?? entry.submittedMeansOfVerification,
            type: dto.type,
            criteria: dto.criteria,
            sexDisaggregated: dto.sexDisaggregated,
            dataSourceHint: dto.dataSourceHint,
          },
          user
        );
        await this.linkToRisks(
          templateId,
          linkRisks,
          indicator.data.code,
          "indicator",
          user
        );
        return indicator;
      }

      case RiskProfileItemType.ACTIVITY: {
        // A developer who picks "Other" for the project activity raises one of these, so the
        // reviewer supplies the short label every list and picker shows. The entry carries
        // only the sentence they typed, which prefills the description.
        if (!dto.name || dto.name.trim() === "") {
          throw this.err(
            "activityNameRequired",
            [entry.entryId],
            HttpStatus.BAD_REQUEST
          );
        }
        return this.itemService.createActivity(
          { templateId, name: dto.name, description: dto.description },
          user
        );
      }

      default:
        throw this.err(
          "reviewTypeMismatch",
          [entry.itemType, "a supported item"],
          HttpStatus.BAD_REQUEST
        );
    }
  }

  // Attaches a newly created measure or indicator to each risk the entry pointed at,
  // preserving whatever that risk already had - the entry adds to the risk, it does not
  // redefine it.
  private async linkToRisks(
    templateId: string,
    riskCodes: string[],
    newCode: string,
    kind: "measure" | "indicator",
    user: User
  ): Promise<void> {
    if (riskCodes.length === 0) return;

    const template = await this.templateService.getTemplateOrThrow(templateId);
    for (const riskCode of riskCodes) {
      const risk = await this.entryRepo.manager.findOne(RiskProfileRisk, {
        where: { versionId: template.draftVersionId, code: riskCode },
      });
      if (!risk) continue;

      const current = await this.itemService.get("risk", risk.id);
      await this.itemService.updateRisk(
        {
          id: risk.id,
          description: current.data.description,
          activityCode: current.data.activityCode,
          sesStandards: current.data.sesStandards,
          ...(kind === "measure"
            ? { measureCodes: [...current.data.measureCodes, newCode] }
            : { indicatorCodes: [...current.data.indicatorCodes, newCode] }),
        },
        user
      );
    }
  }

  async reject(
    dto: RiskProfileReviewRejectDto,
    user: User
  ): Promise<DataResponseDto> {
    this.templateService.assertCanManage(user);

    if (!dto.rejectReason || dto.rejectReason.trim().length === 0) {
      throw this.err("reviewRejectReasonRequired", [], HttpStatus.BAD_REQUEST);
    }

    const resolved = await this.entryRepo.manager.transaction(async (manager) =>
      this.resolveIfPending(manager, dto.entryId, {
        status: RiskProfileReviewStatus.REJECTED,
        rejectReason: dto.rejectReason.trim(),
        reviewNote: dto.reviewNote ?? null,
        reviewedBy: user?.name ?? user?.id?.toString(),
        reviewedTime: new Date().getTime(),
      })
    );

    return new DataResponseDto(HttpStatus.OK, resolved);
  }
}
