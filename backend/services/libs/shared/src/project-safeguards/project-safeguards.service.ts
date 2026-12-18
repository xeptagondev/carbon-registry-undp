import { HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";
import { createHash } from "crypto";

import { ProjectSesRecord } from "../entities/project.ses.record.entity";
import { ProjectSesRisk } from "../entities/project.ses.risk.entity";
import { ProjectSesMeasure } from "../entities/project.ses.measure.entity";
import { ProjectSesIndicator } from "../entities/project.ses.indicator.entity";
import { ProjectSesEvidence } from "../entities/project.ses.evidence.entity";
import { ProjectSesAssessment } from "../entities/project.ses.assessment.entity";
import { User } from "../entities/user.entity";

import { ProjectSectorEnum, resolveProjectSector } from "../enum/project.sector.enum";
import { OverallRiskCategory } from "../enum/overall.risk.category.enum";
import { SesStandard } from "../enum/ses.standard.enum";
import { RiskIndicatorUnit } from "../enum/risk.indicator.enum";
import { RiskSignificance } from "../enum/risk.significance.enum";
import {
  AssessmentScope,
  EvidenceDocType,
  EvidenceOwnerScope,
  EvidenceVisibility,
  MeasureStatus,
  MeasureTiming,
  SesItemOrigin,
  SesRecordStatus,
  SesRiskCategorySource,
  SesRiskState,
  SesSourceReportType,
} from "../enum/project.ses.enum";
import {
  RiskProfileItemType,
  RiskProfileSourceReportType,
} from "../enum/risk.profile.enum";

import {
  finalSignificance,
  highestSignificance,
  suggestSignificance,
} from "../constants/risk.significance.matrix";
import {
  SesEvidencePayload,
  SesRegisterPayload,
  SesVerificationPayload,
} from "../dto/project.safeguards.payload";
import { ProjectSafeguardsValidator } from "./project-safeguards.validator";
import { RiskProfileReviewQueueService } from "../risk-profile-template/risk-profile-review-queue.service";
import { toStorageKey } from "../file-handler/storage-key";

// What the projection needs to know about the report it is being written from. Passed in rather
// than looked up, because the caller is inside addDocument's transaction and already holds all
// of it - and because a second lookup of the activity would be the one read that could disagree
// with the version the document was actually filed under.
export interface SesSourceContext {
  projectRefId: string;
  projectName?: string;
  companyId?: number;
  // The project's sector, already mapped onto the template's vocabulary by toProjectSector:
  // projects store InfSectorEnum ("ENERGY"), templates store ProjectSectorEnum ("Energy").
  sector: ProjectSectorEnum;
  // ActivityEntity.id - a serial integer here, not a uuid.
  activityId?: number;
  // ActivityEntity.version. This is the register's major version: an activity IS one monitoring
  // cycle, because addDocument only opens a new one once the previous reached
  // VERIFICATION_REPORT_VERIFIED.
  activityVersion: number;
  // DocumentEntity.id - what the document views expose as refId.
  sourceDocumentRefId: number;
  sourceDocumentVersion: number;
}

@Injectable()
export class ProjectSafeguardsService {
  constructor(
    @InjectRepository(ProjectSesRecord)
    private recordRepo: Repository<ProjectSesRecord>,
    private readonly reviewQueueService: RiskProfileReviewQueueService
  ) {}

  private actor(user?: User): string | undefined {
    return user?.name ?? user?.id?.toString();
  }

  // Projects and risk profile templates name sectors in two different vocabularies, and this is
  // the one place they meet.
  //
  // A project is created against InfSectorEnum, whose values are the SCREAMING_CASE member names
  // ("ENERGY"), and that is what project_entity.sector holds. The templates key on
  // ProjectSectorEnum, whose values are the display labels ("Energy"). Same ten members, two
  // string forms - so a project's own sector never matches a template's by equality, and the
  // register would reject every real submission if this compared them directly.
  //
  // The bridge is the member name, which both enums share. Values already in the template's
  // vocabulary pass through untouched, so a payload built from a saved register still works.
  static toProjectSector(sector: string | undefined): ProjectSectorEnum {
    const resolved = resolveProjectSector(sector);
    if (resolved) {
      return resolved;
    }

    // Still fails loudly rather than guessing: a register row filed under a sector no template
    // can match is a row no profile will ever be found for.
    throw new HttpException(
      `Project sector "` + String(sector) + `" has no matching risk profile sector.`,
      HttpStatus.BAD_REQUEST
    );
  }

  // ---------------------------------------------------------------- write path

  // Projects one Monitoring Report's safeguards step into the six register tables.
  //
  // Takes the caller's EntityManager so it enlists in addDocument's transaction: a register that
  // committed while its report rolled back would be a period of safeguards data belonging to a
  // report nobody submitted.
  //
  // Returns the record written, or undefined when the report carried no safeguards step at all -
  // which is every monitoring report filed before this feature, and is not an error. See
  // getRecordByDocument's callers for what the absence means downstream.
  async projectFromMonitoringReport(
    payload: SesRegisterPayload | undefined | null,
    context: SesSourceContext,
    user: User,
    em: EntityManager
  ): Promise<ProjectSesRecord | undefined> {
    if (!payload) return undefined;

    ProjectSafeguardsValidator.validateRegister(payload);

    const now = new Date().getTime();
    const actor = this.actor(user);
    const risks = Array.isArray(payload.risks) ? payload.risks : [];

    // ---- version numbers ------------------------------------------------
    // Major from the activity; minor allocated under a lock on the cycle's existing rows, so two
    // concurrent submissions cannot both read revision 0 and both claim to be V1.1. The partial
    // unique index on isLatest is the backstop if they somehow do.
    const cycleNumber = context.activityVersion;
    const { revisionNumber, supersedes } = await this.allocateRevision(
      em,
      context.projectRefId,
      cycleNumber
    );

    // Stand the previous revision down BEFORE inserting this one. UQ_project_ses_one_latest
    // _per_cycle is a plain partial unique index, not a deferred constraint, so it is checked
    // at the insert - two rows claiming isLatest for one cycle is rejected even when the
    // second statement of the same transaction would have resolved it. Doing this first is
    // safe precisely because it is one transaction: anything that fails below rolls the
    // stand-down back with it, so the register is never left with no live record.
    if (supersedes) {
      await em.update(
        ProjectSesRecord,
        { recordId: supersedes.recordId },
        {
          isLatest: false,
          status: SesRecordStatus.SUPERSEDED,
          updatedTime: now,
          updatedBy: actor,
        }
      );
    }

    // ---- record ---------------------------------------------------------
    const screeningEvidence = this.firstScreeningKey(payload);

    const record = await em.save(ProjectSesRecord, {
      projectRefId: context.projectRefId,
      companyId: context.companyId,
      activityId: context.activityId,
      cycleNumber,
      revisionNumber,
      versionLabel: `V${cycleNumber}.${revisionNumber}`,
      supersedesRecordId: supersedes?.recordId,
      isLatest: true,
      sourceReportType: SesSourceReportType.MONITORING_REPORT,
      sourceDocumentRefId: context.sourceDocumentRefId,
      sourceDocumentVersion: context.sourceDocumentVersion,
      monitoringPeriodNo: payload.monitoringPeriodNo,
      periodStart: payload.periodStart,
      periodEnd: payload.periodEnd,
      // From the PROJECT, never from the payload: the sector decides which library was loaded,
      // so taking the client's word for it would let the register disagree with the project
      // record about what was screened.
      sector: context.sector,
      templateId: payload.templateId,
      templateVersionId: payload.templateVersionId,
      templateVersionNumber: payload.templateVersionNumber,
      profileAvailable: payload.profileAvailable === true,
      overallRiskCategory: payload.overallRiskCategory,
      riskCategorySource: payload.riskCategorySource,
      screeningDate: payload.screeningDate,
      // Counts and roll-ups are set after the children are written, below.
      riskCount: 0,
      measureCount: 0,
      indicatorCount: 0,
      status: SesRecordStatus.SUBMITTED,
      submittedBy: actor,
      submittedTime: now,
      createdTime: now,
      createdBy: actor,
      updatedTime: now,
      updatedBy: actor,
    });

    if (screeningEvidence) {
      const evidence = await em.save(ProjectSesEvidence, {
        recordId: record.recordId,
        projectRefId: context.projectRefId,
        ownerScope: EvidenceOwnerScope.RECORD,
        ownerId: record.recordId,
        docType: EvidenceDocType.SESP,
        title: payload.screeningDocumentTitle,
        storageKey: screeningEvidence,
        evidenceDate: payload.screeningDate,
        visibility: EvidenceVisibility.AUTHORIZED,
        createdTime: now,
        createdBy: actor,
        updatedTime: now,
        updatedBy: actor,
      });
      await em.update(
        ProjectSesRecord,
        { recordId: record.recordId },
        { screeningDocumentRefId: evidence.evidenceId }
      );
      record.screeningDocumentRefId = evidence.evidenceId;
    }

    // ---- risks, measures, indicators, evidence --------------------------
    let measureCount = 0;
    let indicatorCount = 0;
    const significances: (RiskSignificance | undefined)[] = [];
    const standards = new Set<SesStandard>();

    for (const [index, riskPayload] of risks.entries()) {
      const origin = riskPayload?.origin ?? SesItemOrigin.CUSTOM;
      const state = riskPayload?.state ?? SesRiskState.ACTIVE;

      const savedRisk = await em.save(ProjectSesRisk, {
        recordId: record.recordId,
        projectRefId: context.projectRefId,
        seq: index + 1,
        origin,
        // Codes only mean something against the pinned version; a Custom risk has none.
        profileRiskCode:
          origin === SesItemOrigin.PROFILE ? riskPayload?.profileRiskCode : undefined,
        // Kept whatever the risk's own origin is: a developer may write their own risk under
        // an activity the registry published, so tying this to the risk would throw away the
        // one code the register can still group that risk by.
        profileActivityCode: riskPayload?.profileActivityCode,
        activityText: riskPayload?.activityText,
        statement: riskPayload?.statement ?? "",
        sesStandards: riskPayload?.sesStandards,
        impact: riskPayload?.impact,
        probability: riskPayload?.probability,
        // Computed here, never taken from the client: the suggestion is only worth storing as
        // evidence of what the grid said, and a client-supplied one would be worth nothing.
        suggestedSignificance: suggestSignificance(
          riskPayload?.impact,
          riskPayload?.probability
        ),
        significance: riskPayload?.significance,
        rationale: riskPayload?.rationale,
        state,
        createdTime: now,
        createdBy: actor,
        updatedTime: now,
        updatedBy: actor,
      });

      // Only live risks roll up: a risk the developer closed during the period did not shape the
      // project's category at the end of it.
      if (state === SesRiskState.ACTIVE) {
        significances.push(riskPayload?.significance);
      }
      for (const standard of riskPayload?.sesStandards ?? []) {
        standards.add(standard);
      }

      // An activity the developer typed is a library candidate in its own right. It has no
      // code, so the absence of one beside a filled activityText is what marks it custom -
      // the risk's own origin says nothing about where its activity came from.
      const activityIsCustom =
        !riskPayload?.profileActivityCode && Boolean(riskPayload?.activityText?.trim());

      await this.enqueueCustom(
        em,
        context,
        user,
        RiskProfileItemType.ACTIVITY,
        riskPayload?.activityText,
        activityIsCustom ? SesItemOrigin.CUSTOM : SesItemOrigin.PROFILE,
        {
          keySuffix: `activity:${index + 1}`,
          pinnedVersionId: payload.templateVersionId,
          pinnedVersionNumber: payload.templateVersionNumber,
        },
        async () => undefined
      );

      await this.enqueueCustom(
        em,
        context,
        user,
        RiskProfileItemType.RISK,
        riskPayload?.statement,
        origin,
        {
          linkedToType: RiskProfileItemType.ACTIVITY,
          linkedToCodes: riskPayload?.profileActivityCode
            ? [riskPayload.profileActivityCode]
            : undefined,
          keySuffix: `risk:${index + 1}`,
          pinnedVersionId: payload.templateVersionId,
          pinnedVersionNumber: payload.templateVersionNumber,
          // The one structured part of a custom risk. A developer who types their own risk
          // still picks its SES standards on the monitoring form, so the reviewer starts from
          // that rather than choosing again from scratch.
          submittedSesStandards: riskPayload?.sesStandards,
        },
        (entryId) =>
          em.update(ProjectSesRisk, { riskId: savedRisk.riskId }, { reviewQueueEntryId: entryId })
      );

      await this.saveEvidence(
        em,
        context,
        record.recordId,
        EvidenceOwnerScope.RISK,
        savedRisk.riskId,
        riskPayload?.evidence,
        now,
        actor
      );

      // Measures first: an indicator may be scoped to one by position, and that position cannot
      // be resolved to an id before the measures exist.
      const measurePayloads = Array.isArray(riskPayload?.measures) ? riskPayload.measures : [];
      const measureIdsBySeq = new Map<number, string>();

      for (const [measureIndex, measurePayload] of measurePayloads.entries()) {
        const measureOrigin = measurePayload?.origin ?? SesItemOrigin.CUSTOM;
        const seq = measureIndex + 1;

        const savedMeasure = await em.save(ProjectSesMeasure, {
          riskId: savedRisk.riskId,
          recordId: record.recordId,
          projectRefId: context.projectRefId,
          seq,
          origin: measureOrigin,
          profileMeasureCode:
            measureOrigin === SesItemOrigin.PROFILE
              ? measurePayload?.profileMeasureCode
              : undefined,
          text: measurePayload?.text ?? "",
          responsibleEntity: measurePayload?.responsibleEntity,
          timing: measurePayload?.timing,
          // Only meaningful beside MeasureTiming.OTHER - dropped otherwise so a client cannot
          // leave stray text sitting under a timing it does not describe.
          customTiming:
            measurePayload?.timing === MeasureTiming.OTHER
              ? measurePayload?.customTiming
              : undefined,
          budgetRef: measurePayload?.budgetRef,
          status: measurePayload?.status ?? MeasureStatus.PLANNED,
          createdTime: now,
          createdBy: actor,
          updatedTime: now,
          updatedBy: actor,
        });

        measureIdsBySeq.set(seq, savedMeasure.measureId);
        measureCount += 1;

        await this.enqueueCustom(
          em,
          context,
          user,
          RiskProfileItemType.MEASURE,
          measurePayload?.text,
          measureOrigin,
          {
            linkedToType: RiskProfileItemType.RISK,
            linkedToCodes: riskPayload?.profileRiskCode
              ? [riskPayload.profileRiskCode]
              : undefined,
            keySuffix: `measure:${index + 1}.${seq}`,
            pinnedVersionId: payload.templateVersionId,
            pinnedVersionNumber: payload.templateVersionNumber,
          },
          (entryId) =>
            em.update(
              ProjectSesMeasure,
              { measureId: savedMeasure.measureId },
              { reviewQueueEntryId: entryId }
            )
        );

        await this.saveEvidence(
          em,
          context,
          record.recordId,
          EvidenceOwnerScope.MEASURE,
          savedMeasure.measureId,
          measurePayload?.evidence,
          now,
          actor
        );
      }

      const indicatorPayloads = Array.isArray(riskPayload?.indicators)
        ? riskPayload.indicators
        : [];

      for (const [indicatorIndex, indicatorPayload] of indicatorPayloads.entries()) {
        const indicatorOrigin = indicatorPayload?.origin ?? SesItemOrigin.CUSTOM;

        const savedIndicator = await em.save(ProjectSesIndicator, {
          riskId: savedRisk.riskId,
          measureId: indicatorPayload?.measureSeq
            ? measureIdsBySeq.get(indicatorPayload.measureSeq)
            : undefined,
          recordId: record.recordId,
          projectRefId: context.projectRefId,
          seq: indicatorIndex + 1,
          origin: indicatorOrigin,
          profileIndicatorCode:
            indicatorOrigin === SesItemOrigin.PROFILE
              ? indicatorPayload?.profileIndicatorCode
              : undefined,
          text: indicatorPayload?.text ?? "",
          unit: indicatorPayload?.unit,
          type: indicatorPayload?.type,
          target: indicatorPayload?.target,
          baseline: indicatorPayload?.baseline,
          criteria: this.normaliseCriteria(indicatorPayload?.criteria),
          meansOfVerification: indicatorPayload?.meansOfVerification,
          dataSource: indicatorPayload?.dataSource,
          responsibility: indicatorPayload?.responsibility,
          disaggregation: indicatorPayload?.disaggregation,
          valueThisPeriod: indicatorPayload?.valueThisPeriod,
          valueNumeric: this.parseNumericValue(
            indicatorPayload?.valueThisPeriod,
            indicatorPayload?.unit
          ),
          selfRating: indicatorPayload?.selfRating,
          createdTime: now,
          createdBy: actor,
          updatedTime: now,
          updatedBy: actor,
        });

        indicatorCount += 1;

        await this.enqueueCustom(
          em,
          context,
          user,
          RiskProfileItemType.INDICATOR,
          indicatorPayload?.text,
          indicatorOrigin,
          {
            linkedToType: RiskProfileItemType.RISK,
            linkedToCodes: riskPayload?.profileRiskCode
              ? [riskPayload.profileRiskCode]
              : undefined,
            keySuffix: `indicator:${index + 1}.${indicatorIndex + 1}`,
            pinnedVersionId: payload.templateVersionId,
            pinnedVersionNumber: payload.templateVersionNumber,
            submittedUnit: indicatorPayload?.unit,
            submittedTarget: indicatorPayload?.target,
            submittedMeansOfVerification: indicatorPayload?.meansOfVerification
              ? [indicatorPayload.meansOfVerification]
              : undefined,
          },
          (entryId) =>
            em.update(
              ProjectSesIndicator,
              { indicatorId: savedIndicator.indicatorId },
              { reviewQueueEntryId: entryId }
            )
        );

        await this.saveEvidence(
          em,
          context,
          record.recordId,
          EvidenceOwnerScope.INDICATOR,
          savedIndicator.indicatorId,
          indicatorPayload?.evidence,
          now,
          actor
        );
      }
    }

    // ---- roll-ups -------------------------------------------------------
    // Written as an update rather than computed before the insert, because the counts and the
    // derived category are facts about rows that did not exist yet.
    const derived = highestSignificance(significances);

    const rollUp = {
      riskCount: risks.length,
      measureCount,
      indicatorCount,
      // Same four tiers, and the register displays the project-level vocabulary, so the cast is
      // a vocabulary bridge rather than a loss - see RiskSignificance's own comment on why the
      // two enums are kept apart despite sharing values.
      derivedRiskCategory: derived
        ? (derived as unknown as OverallRiskCategory)
        : undefined,
      standardsApplied: standards.size ? Array.from(standards) : undefined,
      updatedTime: now,
      updatedBy: actor,
    };

    await em.update(ProjectSesRecord, { recordId: record.recordId }, rollUp);

    return { ...record, ...rollUp } as ProjectSesRecord;
  }

  // ---------------------------------------------------------------- verification

  // Writes the independent certifier's verdicts against the register the Verification Report
  // reviewed.
  //
  // A NO-OP when the monitoring report carried no register - which is every report filed before
  // this feature, and the single case that would otherwise strand a certifier: the stepper has
  // no clickable steps, so a safeguards step they cannot satisfy is a verification report they
  // can never submit. Nothing is written and nothing is thrown.
  async applyVerification(
    payload: SesVerificationPayload | undefined | null,
    context: SesSourceContext,
    monitoringDocumentRefId: number | undefined,
    user: User,
    em: EntityManager
  ): Promise<number> {
    if (!payload || !monitoringDocumentRefId) return 0;

    ProjectSafeguardsValidator.validateVerification(payload);

    const record = await em.findOne(ProjectSesRecord, {
      where: { sourceDocumentRefId: monitoringDocumentRefId },
      order: { sourceDocumentVersion: "DESC" },
    });
    if (!record) return 0;

    const now = new Date().getTime();
    const actor = this.actor(user);
    const ratings = Array.isArray(payload.indicatorRatings) ? payload.indicatorRatings : [];
    const riskReviews = Array.isArray(payload.riskReviews) ? payload.riskReviews : [];

    // Only indicators belonging to the record under review may be rated. Without this, a
    // hand-rolled call could attach a Fail to another project's indicator and it would show up
    // on that project's register with this certifier's name on it.
    const ownIndicators = await em.find(ProjectSesIndicator, {
      where: { recordId: record.recordId },
      select: ["indicatorId"],
    });
    const ownIds = new Set(ownIndicators.map((i) => i.indicatorId));

    // Same guard, one level up: a risk verdict may only land on a risk of this record.
    const ownRisks = await em.find(ProjectSesRisk, {
      where: { recordId: record.recordId },
      select: ["riskId"],
    });
    const ownRiskIds = new Set(ownRisks.map((r) => r.riskId));

    const base = {
      recordId: record.recordId,
      projectRefId: record.projectRefId,
      sourceReportType: SesSourceReportType.VERIFICATION_REPORT,
      sourceDocumentRefId: context.sourceDocumentRefId,
      sourceDocumentVersion: context.sourceDocumentVersion,
      assessedBy: actor,
      assessedByCompanyId: user?.companyId,
      assessedTime: now,
      createdTime: now,
      createdBy: actor,
      updatedTime: now,
      updatedBy: actor,
    };

    let written = 0;

    // The Remarks box. One row per verification report version; a re-submitted version 2 adds
    // its own rather than overwriting version 1's, which is the whole reason verdicts are not a
    // column on the indicator row.
    if (payload.remarks) {
      await this.upsertAssessment(
        em,
        { ...base, scope: AssessmentScope.RECORD, targetId: null, comment: payload.remarks },
        AssessmentScope.RECORD,
        null
      );

      // Cached onto the record so the register reads one overall note without walking the
      // assessment table; the row above stays as the per-version history.
      await em.update(
        ProjectSesRecord,
        { recordId: record.recordId },
        {
          remarks: payload.remarks,
          remarksBy: actor,
          remarksTime: now,
          updatedTime: now,
          updatedBy: actor,
        }
      );

      written += 1;
    }

    for (const entry of ratings) {
      if (!entry?.indicatorId || !ownIds.has(entry.indicatorId)) continue;
      if (!entry?.rating && !entry?.comment) continue;

      await this.upsertAssessment(
        em,
        {
          ...base,
          scope: AssessmentScope.INDICATOR,
          targetId: entry.indicatorId,
          rating: entry.rating,
          comment: entry.comment,
        },
        AssessmentScope.INDICATOR,
        entry.indicatorId
      );

      // The same cache as the risk verdict below: newest Indicator-scope verdict mirrored onto
      // the indicator row, so the register's fact row carries its own rating.
      await em.update(
        ProjectSesIndicator,
        { indicatorId: entry.indicatorId },
        {
          vvbRating: entry.rating,
          vvbComment: entry.comment,
          verifiedBy: actor,
          verifiedTime: now,
          updatedTime: now,
          updatedBy: actor,
        }
      );

      written += 1;
    }

    // The per-risk verdict: the client ER's ProjectRisk.validatorReview, stored as a Risk-
    // scoped assessment rather than columns on the risk row, so a re-submitted verification
    // report keeps the earlier version's verdict instead of overwriting it. by and at come
    // from base - the authenticated certifier and this submission - never from the payload.
    let riskVerdictsWritten = 0;

    for (const entry of riskReviews) {
      if (!entry?.riskId || !ownRiskIds.has(entry.riskId)) continue;
      if (!entry?.significance && !entry?.comment) continue;

      await this.upsertAssessment(
        em,
        {
          ...base,
          scope: AssessmentScope.RISK,
          targetId: entry.riskId,
          significance: entry.significance,
          comment: entry.comment,
        },
        AssessmentScope.RISK,
        entry.riskId
      );

      // project_ses_assessment stays the full history; these four columns are a cache of its
      // newest Risk-scope row, kept here so a plain select against project_ses_risk shows the
      // certifier's verdict without a join. Always overwritten rather than compared against a
      // stored version, because a verification report can only be filed for the activity in
      // its current stage - there is no path that reviews this risk's record out of order.
      await em.update(
        ProjectSesRisk,
        { riskId: entry.riskId },
        {
          validatorSignificance: entry.significance,
          validatorComment: entry.comment,
          validatedBy: actor,
          validatedTime: now,
          updatedTime: now,
          updatedBy: actor,
        }
      );

      riskVerdictsWritten += 1;
      written += 1;
    }

    // The project's overall category, recomputed off the FINAL per-risk ratings now that the
    // certifier has had their say. Highest wins, as at submit - what changes here is which
    // rating each risk contributes: the certifier's where they gave one, the developer's where
    // they did not. Without this the register would keep charting the developer's self-
    // assessment as the project's category even after a certifier revised it, which is the
    // one number the whole page exists to be trusted on.
    //
    // Only when a risk verdict was actually filed: an indicator rating or a remark says
    // nothing about any risk's significance, and recomputing on those would be a write that
    // cannot change anything.
    if (riskVerdictsWritten) {
      await this.rollUpFinalCategory(em, record.recordId, now, actor);
    }

    return written;
  }

  // ---------------------------------------------------------------- helpers

  // Re-rolls one record's derived category from the rows as they now stand.
  //
  // Reads the risks back rather than working from the payload: a verification report rates
  // only the risks the certifier chose to revise, so the category depends just as much on the
  // ones it said nothing about. Active risks only, as at submit - a risk closed during the
  // period did not shape the project's category at the end of it.
  private async rollUpFinalCategory(
    em: EntityManager,
    recordId: string,
    now: number,
    actor?: string
  ): Promise<void> {
    const risks = await em.find(ProjectSesRisk, {
      where: { recordId, state: SesRiskState.ACTIVE },
    });

    const derived = highestSignificance(risks.map((risk) => finalSignificance(risk)));

    await em.update(
      ProjectSesRecord,
      { recordId },
      {
        // Null, not undefined, when nothing is rated: TypeORM drops an undefined field from
        // the UPDATE, which would leave a stale category standing.
        derivedRiskCategory: derived
          ? (derived as unknown as OverallRiskCategory)
          : null,
        updatedTime: now,
        updatedBy: actor,
      }
    );
  }

  // Allocates the next revision within a cycle, holding a row lock on the cycle's existing
  // records for the rest of the transaction.
  //
  // Deliberately NOT derived from DocumentEntity.version. The monitoring resubmission branch of
  // addDocument finds the previous document WITHOUT filtering by type, while a verification
  // report is filed under the same activityId with a project-global version - so a verification
  // report at version 3 pushes the next monitoring resubmission to 4 rather than 2, and document
  // versions within one cycle can skip. Counting the register's own rows is immune to that.
  private async allocateRevision(
    em: EntityManager,
    projectRefId: string,
    cycleNumber: number
  ): Promise<{ revisionNumber: number; supersedes?: ProjectSesRecord }> {
    const existing = await em
      .createQueryBuilder(ProjectSesRecord, "r")
      .setLock("pessimistic_write")
      .where(`r."projectRefId" = :projectRefId`, { projectRefId })
      .andWhere(`r."cycleNumber" = :cycleNumber`, { cycleNumber })
      .orderBy(`r."revisionNumber"`, "DESC")
      .getMany();

    if (!existing.length) {
      return { revisionNumber: 0 };
    }

    return {
      revisionNumber: existing[0].revisionNumber + 1,
      // The one that was current, which is not necessarily the highest-numbered if a previous
      // submission failed between writing its record and flipping the old one.
      supersedes: existing.find((r) => r.isLatest) ?? existing[0],
    };
  }

  // One assessment row, replacing the same reviewer's earlier verdict on the same target within
  // the same report version. Idempotent: re-submitting the same version updates rather than
  // duplicating, which is what the two unique keys on the table exist to guarantee.
  private async upsertAssessment(
    em: EntityManager,
    values: Record<string, unknown>,
    scope: AssessmentScope,
    targetId: string | null
  ): Promise<void> {
    const existing = await em.findOne(ProjectSesAssessment, {
      where: {
        scope,
        targetId: targetId ?? null,
        sourceDocumentRefId: values.sourceDocumentRefId as number,
        sourceDocumentVersion: values.sourceDocumentVersion as number,
      },
    });

    if (existing) {
      await em.update(
        ProjectSesAssessment,
        { assessmentId: existing.assessmentId },
        {
          rating: values.rating as any,
          significance: values.significance as any,
          comment: values.comment as string,
          assessedBy: values.assessedBy as string,
          assessedTime: values.assessedTime as number,
          updatedTime: values.updatedTime as number,
          updatedBy: values.updatedBy as string,
        }
      );
      return;
    }

    await em.save(ProjectSesAssessment, values as any);
  }

  private async saveEvidence(
    em: EntityManager,
    context: SesSourceContext,
    recordId: string,
    ownerScope: EvidenceOwnerScope,
    ownerId: string,
    evidence: SesEvidencePayload[] | undefined,
    now: number,
    actor?: string
  ): Promise<void> {
    for (const item of evidence ?? []) {
      // Nothing to substantiate: an indicator can cite a means of verification without
      // attaching anything, and an empty row would read on the register as evidence that exists.
      if (!item?.storageKey && !item?.externalUrl) continue;

      await em.save(ProjectSesEvidence, {
        recordId,
        projectRefId: context.projectRefId,
        ownerScope,
        ownerId,
        docType: item.docType,
        title: item.title,
        // toStorageKey, not the value as sent: the client echoes back whatever URL the file-url
        // interceptor resolved for it on the way out, and storing that would pin the row to one
        // storage backend and one signing lifetime. A key that matches no prefix - a developer's
        // own external link - is left untouched by it.
        storageKey: item.storageKey ? toStorageKey(item.storageKey) : undefined,
        externalUrl: item.externalUrl,
        fileHash: item.fileHash,
        evidenceDate: item.evidenceDate,
        producedBy: item.producedBy,
        visibility: item.visibility ?? EvidenceVisibility.AUTHORIZED,
        createdTime: now,
        createdBy: actor,
        updatedTime: now,
        updatedBy: actor,
      });
    }
  }

  // Queues one "Other" row for the registry to fold back into the sector library.
  //
  // sourceKey is the idempotency key the review queue entity's own comment specifies, and
  // includes the document VERSION: re-saving the same report must not queue the same sentence
  // twice, but a genuinely new revision carrying the same wording is a new submission the
  // registry may want to see again alongside its new context.
  private async enqueueCustom(
    em: EntityManager,
    context: SesSourceContext,
    user: User,
    itemType: RiskProfileItemType,
    text: string | undefined,
    origin: SesItemOrigin,
    extras: {
      linkedToType?: RiskProfileItemType;
      linkedToCodes?: string[];
      keySuffix: string;
      pinnedVersionId?: string;
      pinnedVersionNumber?: number;
      submittedUnit?: RiskIndicatorUnit;
      submittedTarget?: string;
      submittedMeansOfVerification?: string[];
      submittedSesStandards?: string[];
    },
    onQueued: (entryId: string) => Promise<unknown>
  ): Promise<void> {
    if (origin !== SesItemOrigin.CUSTOM) return;

    const submittedText = text?.trim();
    if (!submittedText) return;

    const hash = createHash("sha1").update(submittedText).digest("hex").slice(0, 16);
    const sourceKey = `${context.sourceDocumentRefId}:${context.sourceDocumentVersion}:${extras.keySuffix}:${hash}`;

    const entry = await this.reviewQueueService.enqueue(
      {
        sector: context.sector,
        itemType,
        submittedText,
        submittedUnit: extras.submittedUnit,
        submittedTarget: extras.submittedTarget,
        submittedMeansOfVerification: extras.submittedMeansOfVerification,
        submittedSesStandards: extras.submittedSesStandards,
        projectRefId: context.projectRefId,
        projectName: context.projectName,
        reportType: RiskProfileSourceReportType.MONITORING_REPORT,
        reportVersion: String(context.sourceDocumentVersion),
        reportId: String(context.sourceDocumentRefId),
        pinnedVersionId: extras.pinnedVersionId,
        pinnedVersionNumber: extras.pinnedVersionNumber,
        linkedToType: extras.linkedToType,
        linkedToCodes: extras.linkedToCodes,
        submittedBy: this.actor(user) ?? "",
        submittedByCompanyId: user?.companyId,
        sourceKey,
      },
      em
    );

    if (entry?.entryId) {
      await onQueued(entry.entryId);
    }
  }

  // The screening document carried over from the PDD. The form sends an array because the
  // underlying Upload component always does, but the record holds one.
  private firstScreeningKey(payload: SesRegisterPayload): string | undefined {
    const raw = payload.screeningDocument;
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (!value || typeof value !== "string") return undefined;
    return toStorageKey(value);
  }

  // Drops a criteria object that carries no bands at all, so "the profile had no criteria" and
  // "the profile had empty criteria" are not two different-looking rows.
  private normaliseCriteria(
    criteria: { fail?: string; needsWork?: string; pass?: string } | undefined
  ): { fail: string; needsWork?: string; pass: string } | undefined {
    if (!criteria) return undefined;
    const { fail, needsWork, pass } = criteria;
    if (!fail && !needsWork && !pass) return undefined;
    return { fail: fail ?? "", needsWork, pass: pass ?? "" };
  }

  // Pulls the leading number out of a reported value, for the units where a number is what the
  // value means.
  //
  // Reported values are prose as often as numbers - "22% (164 of 738 farmers geolocated)" is a
  // truthful answer and "22" is not - so the text is kept verbatim and this is the chartable
  // shadow of it. Returns undefined rather than 0 when nothing parses: an indicator whose value
  // is "not yet measured" has no number, and a zero there would read as a measured zero on every
  // chart that averages the column.
  private parseNumericValue(
    value: string | undefined,
    unit: RiskIndicatorUnit | undefined
  ): number | undefined {
    if (!value) return undefined;
    if (
      unit !== RiskIndicatorUnit.PERCENTAGE &&
      unit !== RiskIndicatorUnit.COUNT &&
      unit !== RiskIndicatorUnit.RATIO
    ) {
      return undefined;
    }

    const match = value.trim().match(/^[^0-9+-]*([+-]?\d+(?:[.,]\d+)?)/);
    if (!match) return undefined;

    const parsed = Number(match[1].replace(",", "."));
    return Number.isFinite(parsed) ? parsed : undefined;
  }
}
