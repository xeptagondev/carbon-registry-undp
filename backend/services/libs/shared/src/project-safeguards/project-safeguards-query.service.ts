import { ForbiddenException, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";

import { ProjectSesRecord } from "../entities/project.ses.record.entity";
import { ProjectSesRisk } from "../entities/project.ses.risk.entity";
import { ProjectSesMeasure } from "../entities/project.ses.measure.entity";
import { ProjectSesIndicator } from "../entities/project.ses.indicator.entity";
import { ProjectSesEvidence } from "../entities/project.ses.evidence.entity";

import { DataResponseDto } from "../dto/data.response.dto";
import { HelperService } from "../util/helpers.service";
import { SesRecordStatus } from "../enum/project.ses.enum";
import { DocumentStatus } from "../enum/document.status";
import { CompanyRole } from "../enum/company.role.enum";

// Columns a client may sort the register feed by. The key is interpolated into ORDER BY, so an
// unchecked one is attacker-controlled SQL - the same reason the review queue keeps a whitelist.
const SORTABLE = [
  "seq",
  "statement",
  "significance",
  "impact",
  "probability",
  "projectRefId",
  "createdTime",
];

@Injectable()
export class ProjectSafeguardsQueryService {
  constructor(
    @InjectRepository(ProjectSesRecord)
    private recordRepo: Repository<ProjectSesRecord>,
    private readonly helperService: HelperService
  ) {}

  // ---------------------------------------------------------------- single record

  // The full nested register behind one report, which is what the Verification Report's
  // safeguards step opens read-only.
  //
  // Returns null rather than throwing when there is no record. That is not an edge case: it is
  // every monitoring report submitted before this feature shipped, plus any already awaiting
  // verification on the day it ships. A 404 here would surface in the stepper as a failed step
  // the certifier cannot get past - neither stepper passes onChange to its <Steps>, so
  // navigation is strictly next/prev and an unsatisfiable step means the verification report can
  // never be submitted at all. The caller renders a notice instead.
  async getRecordByDocument(
    sourceDocumentRefId: number,
    manager?: EntityManager
  ): Promise<Record<string, any> | null> {
    const m = manager ?? this.recordRepo.manager;

    const record = await m.findOne(ProjectSesRecord, {
      where: { sourceDocumentRefId },
      order: { sourceDocumentVersion: "DESC" },
    });
    if (!record) return null;

    return this.expand(record, m);
  }

  // The live register for a project: the newest revision of each monitoring cycle, or of one
  // named cycle. Cycles with no record are simply absent - see the record entity's note on
  // legacy projects, which start mid-ladder and legitimately have gaps.
  async getLatestRecord(
    projectRefId: string,
    cycleNumber?: number,
    manager?: EntityManager
  ): Promise<Record<string, any> | null> {
    const m = manager ?? this.recordRepo.manager;

    const record = await m.findOne(ProjectSesRecord, {
      where: {
        projectRefId,
        isLatest: true,
        ...(cycleNumber !== undefined ? { cycleNumber } : {}),
      },
      order: { cycleNumber: "DESC" },
    });
    if (!record) return null;

    return this.expand(record, m);
  }

  // The register an activity carries, regardless of which document is asking. A Verification
  // Report reopened later cannot rely on navigation state to say which monitoring document it
  // reviews - a refresh or a direct link loses that state, and the step would wrongly read as
  // "no safeguards data" even though a record exists. activityId is a column on the document
  // row itself (DocumentsViewEntity), so a client that already fetched its own document for
  // any reason has it for free, with nothing extra to pass in.
  //
  // isLatest, not sourceDocumentRefId: a verification report reviews the activity's CURRENT
  // monitoring submission, which after a correction is a later document than the one the
  // verification report may have first opened against.
  async getRecordForActivity(
    activityId: number,
    user?: Record<string, any>
  ): Promise<DataResponseDto> {
    const record = await this.recordRepo.manager.findOne(ProjectSesRecord, {
      where: { activityId, isLatest: true },
    });
    const expanded = record ? await this.expand(record, this.recordRepo.manager) : null;
    this.assertCompanyScope(expanded, user);
    return new DataResponseDto(HttpStatus.OK, expanded);
  }

  async getRecord(
    sourceDocumentRefId: number,
    user?: Record<string, any>
  ): Promise<DataResponseDto> {
    const record = await this.getRecordByDocument(sourceDocumentRefId);
    this.assertCompanyScope(record, user);
    // 200 with a null body, for the reason getRecordByDocument explains.
    return new DataResponseDto(HttpStatus.OK, record);
  }

  // The HTTP face of getLatestRecord. Separate from it so the write path and the specs can keep
  // calling the plain lookup with an EntityManager, and so the scope check sits on exactly the
  // path a request arrives by.
  async getLatestForUser(
    projectRefId: string,
    cycleNumber?: number,
    user?: Record<string, any>
  ): Promise<DataResponseDto> {
    const record = await this.getLatestRecord(projectRefId, cycleNumber);
    this.assertCompanyScope(record, user);
    return new DataResponseDto(HttpStatus.OK, record);
  }

  // A developer reads its own company's registers and no one else's; a certifier and the DNA read
  // any, because reviewing another company's report is their whole function.
  //
  // Enforced here rather than as a CASL condition on the Read rule. PoliciesGuardEx builds a bare
  // instance of the subject from the request body to test a conditional rule against, and a GET
  // has no body - so a conditioned Read grant evaluates companyId against undefined and fails
  // closed, which is why every other subject in casl-ability.factory grants Read unconditioned
  // and scopes in the service. This is that scope.
  private assertCompanyScope(
    record: Record<string, any> | null,
    user?: Record<string, any>
  ): void {
    if (!record || !user) return;
    if (user.companyRole !== CompanyRole.PROJECT_DEVELOPER) return;

    // Compared as strings on purpose. companyId is a bigint column, and node-postgres hands
    // bigints back as strings to keep precision, while the one on the JWT is a number - so a
    // strict === here refuses the developer its own register. The in-memory spec harness does
    // not reproduce that coercion, which is why the string comparison is spelled out rather
    // than left to look like an accident.
    if (String(record.companyId) === String(user.companyId)) return;

    throw new ForbiddenException(
      this.helperService.formatReqMessagesString("user.userUnAUth", [])
    );
  }

  // Loads a record's children and nests them. Four flat reads keyed by recordId rather than a
  // join tree: the register is read whole or not at all, and the flat reads are what the
  // (recordId) indexes on each child table exist for.
  //
  // project_ses_assessment is deliberately NOT read here. Every verdict it holds is mirrored
  // onto the row it judges - record.remarks, risk.validatorSignificance, indicator.vvbRating -
  // in the same transaction that writes it, so the current verdict arrives with the row and
  // callers never resolve a version or index into a sorted array. The table stays as the
  // append-only audit log of what every verification report version said; query it directly
  // when that history is the question.
  private async expand(
    record: ProjectSesRecord,
    m: EntityManager
  ): Promise<Record<string, any>> {
    const [risks, measures, indicators, evidence] = await Promise.all([
      m.find(ProjectSesRisk, { where: { recordId: record.recordId }, order: { seq: "ASC" } }),
      m.find(ProjectSesMeasure, {
        where: { recordId: record.recordId },
        order: { seq: "ASC" },
      }),
      m.find(ProjectSesIndicator, {
        where: { recordId: record.recordId },
        order: { seq: "ASC" },
      }),
      m.find(ProjectSesEvidence, { where: { recordId: record.recordId } }),
    ]);

    const evidenceFor = (scope: string, ownerId: string) =>
      evidence.filter((e) => e.ownerScope === scope && e.ownerId === ownerId);

    return {
      ...record,
      screeningDocument: record.screeningDocumentRefId
        ? evidence.find((e) => e.evidenceId === record.screeningDocumentRefId) ?? null
        : null,
      risks: risks.map((risk) => ({
        ...risk,
        evidence: evidenceFor("Risk", risk.riskId),
        measures: measures
          .filter((measure) => measure.riskId === risk.riskId)
          .map((measure) => ({
            ...measure,
            evidence: evidenceFor("Measure", measure.measureId),
          })),
        indicators: indicators
          .filter((indicator) => indicator.riskId === risk.riskId)
          .map((indicator) => ({
            ...indicator,
            evidence: evidenceFor("Indicator", indicator.indicatorId),
          })),
      })),
    };
  }

  // ---------------------------------------------------------------- status sync

  // Mirrors the certifier's decision on a monitoring report onto the register record.
  //
  // Without this the register keeps charting a rejected report's risks as live data: the
  // document goes IC_REJECTED and the activity goes MONITORING_REPORT_REJECTED, but the record
  // stays Submitted and keeps its isLatest flag, so every "current state" read still returns it.
  // An approval is the other half - a record nobody confirmed and a record the certifier accepted
  // should not look the same on a dashboard that informs issuance.
  //
  // isLatest is deliberately NOT cleared on a rejection: the returned revision is still the most
  // recent thing submitted for that cycle until a correction supersedes it, and clearing it would
  // leave the cycle with no current record at all. Readers that must exclude returned work filter
  // on status, which is why Returned exists as a status rather than as a missing flag.
  async syncRecordStatus(
    sourceDocumentRefId: number,
    action: DocumentStatus,
    actor: string | undefined,
    manager?: EntityManager
  ): Promise<void> {
    const status =
      action === DocumentStatus.IC_REJECTED
        ? SesRecordStatus.RETURNED
        : action === DocumentStatus.IC_APPROVED
        ? SesRecordStatus.ACCEPTED
        : undefined;

    if (!status) return;

    const m = manager ?? this.recordRepo.manager;

    // Scoped to the live revision: an older, already-superseded revision of the same cycle keeps
    // the status it had when it was replaced.
    await m.update(
      ProjectSesRecord,
      { sourceDocumentRefId, isLatest: true },
      { status, updatedTime: new Date().getTime(), updatedBy: actor }
    );
  }

}
