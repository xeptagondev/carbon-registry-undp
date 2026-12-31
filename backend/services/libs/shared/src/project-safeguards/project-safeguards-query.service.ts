import { ForbiddenException, HttpException, HttpStatus, Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";

import { ProjectSesRecord } from "../entities/project.ses.record.entity";
import { ProjectSesRisk } from "../entities/project.ses.risk.entity";
import { ProjectSesMeasure } from "../entities/project.ses.measure.entity";
import { ProjectSesIndicator } from "../entities/project.ses.indicator.entity";
import { ProjectSesEvidence } from "../entities/project.ses.evidence.entity";
import { ProjectEntity } from "../entities/projects.entity";
import { ProjectSesRegisterSummaryViewEntity } from "../view-entities/project.ses.register.summary.view.entity";

import { DataResponseDto } from "../dto/data.response.dto";
import { DataListResponseDto } from "../dto/data.list.response";
import { ProjectSesRegisterQueryDto } from "../dto/project.ses.register.query.dto";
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

// Columns the Risk Register list page may sort by, whitelisted on the same grounds as SORTABLE
// above: the key reaches ORDER BY, so it is checked before it gets there.
const REGISTER_SORTABLE = [
  "projectName",
  "projectRefId",
  "sector",
  "versionLabel",
  "cycleNumber",
  "derivedRiskCategory",
  "riskCount",
  "measureCount",
  "indicatorCount",
  "status",
  "submittedTime",
];

const REGISTER_VIEW = "project_ses_register_summary_view_entity";

@Injectable()
export class ProjectSafeguardsQueryService {
  constructor(
    @InjectRepository(ProjectSesRecord)
    private recordRepo: Repository<ProjectSesRecord>,
    @InjectRepository(ProjectSesRegisterSummaryViewEntity)
    private registerRepo: Repository<ProjectSesRegisterSummaryViewEntity>,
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

  // Who may read a safeguards register AT ALL, as opposed to which registers they then see.
  //
  // PoliciesGuardEx is passed onlyInject on every route here, for the reason the controller
  // sets out: the PD's Read rule is conditioned on companyId, and the guard would test that
  // condition against a bare subject built from a request that carries no company - failing
  // closed on exactly the developer the rule is for. onlyInject turns the guard into an
  // injector, and an injector refuses nobody: a role with NO Read(ProjectSesRecord) rule
  // produces no abilityCondition, which the feed reads as "no filter" rather than "no access"
  // and hands back every project in the country.
  //
  // So the grant has to be re-stated here, and this is the list casl-ability.factory.ts
  // actually gives it to. Ministry, ClimateFund, ExecutiveCommittee and API are absent on
  // purpose - Ministry most pointedly, whose block says in as many words that the DNA-only
  // feature set is deliberately not mirrored to it.
  //
  // Keep in step with the three can(Action.Read, ProjectSesRecord) grants in that factory. A
  // fourth grant added there without a line here is a role that can be read-granted and still
  // refused; a line here without a grant there is this check standing alone, which is the
  // situation it exists to end.
  private static readonly READERS = [
    CompanyRole.DESIGNATED_NATIONAL_AUTHORITY,
    CompanyRole.PROJECT_DEVELOPER,
    CompanyRole.INDEPENDENT_CERTIFIER,
  ];

  // No user means an internal caller - the write path and the specs hand the plain lookups an
  // EntityManager and no actor. Every HTTP route arrives with one, behind JwtAuthGuard.
  private assertCanRead(user?: Record<string, any>): void {
    if (!user) return;
    if (ProjectSafeguardsQueryService.READERS.includes(user.companyRole)) return;

    throw new ForbiddenException(
      this.helperService.formatReqMessagesString("user.userUnAUth", [])
    );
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
    // Before the null-record shortcut: whether a role may read registers is not a question
    // about this particular record, and answering 200-with-null to a role that may not read
    // one at all would make "no register here" indistinguishable from "none you can see".
    this.assertCanRead(user);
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

  // ---------------------------------------------------------------- register feed

  // The Risk Register list page: one row per project, carrying its newest register.
  //
  // Paged, sorted and filtered in one statement over the summary view - see that view for why
  // "newest record per project" is resolved in SQL. Shaped after
  // RiskProfileReviewQueueService.query, which is the other QueryDto feed in this feature.
  async queryRegister(
    query: ProjectSesRegisterQueryDto,
    abilityCondition: string,
    user?: Record<string, any>
  ): Promise<DataListResponseDto> {
    // First, and not left to the guard: see assertCanRead. Without it this feed answers a
    // Ministry or API user with the entire portfolio.
    this.assertCanRead(user);

    const page = query.page && query.page > 0 ? query.page : 1;
    const size = query.size && query.size > 0 ? query.size : 10;
    const skip = size * page - size;

    const qb = this.registerRepo.createQueryBuilder(REGISTER_VIEW);

    // The developer's CASL condition (companyId) arrives through here, which is what keeps one
    // developer out of another's registers without this method knowing about it.
    const where = this.helperService.generateWhereClause(
      query,
      this.helperService.parseMongoQueryToSQLWithTable(REGISTER_VIEW, abilityCondition),
      this.registerRepo.metadata,
      REGISTER_VIEW
    );
    if (where[0]) qb.where(...where);

    // A certifier's scope is the project's assignment, not a company match: the record carries
    // the DEVELOPER's companyId, so comparing on it would hide exactly the registers a certifier
    // exists to review. Conditioned here rather than in CASL for that reason - see the certifier
    // block in casl-ability.factory.ts.
    if (user?.companyRole === CompanyRole.INDEPENDENT_CERTIFIER) {
      qb.andWhere(
        `CAST(:certifierCompanyId AS bigint) = ANY("${REGISTER_VIEW}"."independentCertifiers")`,
        { certifierCompanyId: user.companyId }
      );
    }

    // COALESCE, because that is what the column shows: the list falls back to the screened
    // category where no risk was rated, and a filter that matched only the derived value would
    // hide rows the user can see carrying the category they filtered for.
    if (query.categories?.length) {
      qb.andWhere(
        `COALESCE("${REGISTER_VIEW}"."derivedRiskCategory", "${REGISTER_VIEW}"."overallRiskCategory") IN (:...categories)`,
        { categories: query.categories }
      );
    }

    if (query.sector) {
      qb.andWhere(`"${REGISTER_VIEW}"."sector" = :sector`, { sector: query.sector });
    }

    if (query.search?.trim()) {
      // LIKE wildcards in the search text are escaped: a developer typing "100%" is searching
      // for that name, not for every project.
      const term = query.search.trim().replace(/[\\%_]/g, (c) => `\\${c}`);
      // Name OR reference. The column shows the project's name and falls back to its
      // reference where the project row is gone, so a search that matched only the name would
      // come back empty for a row the user can see and is typing the text of.
      qb.andWhere(
        `("${REGISTER_VIEW}"."projectName" ILIKE :search OR "${REGISTER_VIEW}"."projectRefId" ILIKE :search)`,
        { search: `%${term}%` }
      );
    }

    if (query?.sort?.key) {
      if (!REGISTER_SORTABLE.includes(query.sort.key)) {
        throw new HttpException(
          this.helperService.formatReqMessagesString("riskProfileTemplate.cannotSortBy", [
            query.sort.key,
            "Risk register",
          ]),
          HttpStatus.BAD_REQUEST
        );
      }
      const direction = query.sort.order === "DESC" ? "DESC" : "ASC";
      if (query.sort.key === "derivedRiskCategory") {
        // Sort what the column shows: the derived category, else the screened one (the list falls
        // back the same way). Cast to text so it is alphabetical even if the column is a Postgres
        // enum, which would otherwise sort by declaration order; unrated rows go last either way.
        qb.orderBy(
          `COALESCE("${REGISTER_VIEW}"."derivedRiskCategory", "${REGISTER_VIEW}"."overallRiskCategory")::text`,
          direction,
          "NULLS LAST"
        ).addOrderBy(`"${REGISTER_VIEW}"."submittedTime"`, "DESC");
      } else {
        qb.orderBy(`"${REGISTER_VIEW}".${this.helperService.generateSortCol(query.sort.key)}`, direction);
      }
    } else {
      qb.orderBy(`"${REGISTER_VIEW}"."submittedTime"`, "DESC");
    }

    const resp = await qb.offset(skip).limit(size).getManyAndCount();
    return new DataListResponseDto(
      resp.length > 0 ? resp[0] : undefined,
      resp.length > 1 ? resp[1] : undefined
    );
  }

  // Every register the project has filed, newest first - what the Risk Profile's version
  // dropdown lists.
  //
  // ALL of them, including superseded revisions and returned ones. A record is immutable and a
  // correction writes a new one, so the superseded revision is the only surviving account of
  // what was first submitted; dropping it from the dropdown would make a rejection invisible.
  async listVersions(
    projectRefId: string,
    user?: Record<string, any>
  ): Promise<DataListResponseDto> {
    const records = await this.recordRepo.find({
      where: { projectRefId },
      order: { cycleNumber: "DESC", revisionNumber: "DESC" },
    });

    // Scoped off the first row rather than the project: every record of one project carries the
    // same developer, and an empty list tells a caller nothing it could not already guess.
    await this.assertProjectAccess(projectRefId, records[0]?.companyId, user);

    // The project's name travels with the versions rather than in a call of its own: the Risk
    // Profile can be opened by a direct link, where there is no list row to have carried it.
    const project = records.length
      ? await this.recordRepo.manager.findOne(ProjectEntity, {
          where: { refId: projectRefId },
        })
      : null;

    const versions = records.map((record) => ({
      projectRefId: record.projectRefId,
      projectName: project?.title,
      recordId: record.recordId,
      versionLabel: record.versionLabel,
      cycleNumber: record.cycleNumber,
      revisionNumber: record.revisionNumber,
      isLatest: record.isLatest,
      status: record.status,
      sourceReportType: record.sourceReportType,
      sourceDocumentRefId: record.sourceDocumentRefId,
      monitoringPeriodNo: record.monitoringPeriodNo,
      submittedBy: record.submittedBy,
      submittedTime: record.submittedTime,
      riskCount: record.riskCount,
      derivedRiskCategory: record.derivedRiskCategory,
      overallRiskCategory: record.overallRiskCategory,
    }));

    return new DataListResponseDto(versions, versions.length);
  }

  // One named version of a register, expanded. The Risk Profile reads by recordId rather than by
  // document or cycle because the dropdown offers superseded revisions, which no other read here
  // can reach: getLatestRecord filters on isLatest and getRecordByDocument returns the newest
  // record of a document.
  async getRecordById(
    recordId: string,
    user?: Record<string, any>
  ): Promise<DataResponseDto> {
    const record = await this.recordRepo.findOne({ where: { recordId } });
    if (!record) {
      throw new HttpException(
        this.helperService.formatReqMessagesString("riskProfileTemplate.recordNotFound", [
          recordId,
        ]),
        HttpStatus.NOT_FOUND
      );
    }

    await this.assertProjectAccess(record.projectRefId, record.companyId, user);
    return new DataResponseDto(
      HttpStatus.OK,
      await this.expand(record, this.recordRepo.manager)
    );
  }

  // The scope the two reads above share: a developer reads its own company's registers, a
  // certifier those of the projects it is assigned to, the DNA all of them.
  //
  // The certifier half is not in assertCompanyScope because the reads that use that one are the
  // report steppers, where the certifier's reach is already settled by the document endpoints.
  // Here the caller arrives with a project id out of a portfolio list, so the assignment is the
  // only thing standing between a certifier and every other certifier's projects.
  private async assertProjectAccess(
    projectRefId: string,
    companyId: number | undefined,
    user?: Record<string, any>
  ): Promise<void> {
    this.assertCanRead(user);
    if (!user) return;

    if (user.companyRole === CompanyRole.PROJECT_DEVELOPER) {
      // String-compared for the bigint reason assertCompanyScope sets out.
      if (companyId === undefined || String(companyId) === String(user.companyId)) return;
      throw new ForbiddenException(
        this.helperService.formatReqMessagesString("user.userUnAUth", [])
      );
    }

    if (user.companyRole === CompanyRole.INDEPENDENT_CERTIFIER) {
      const project = await this.recordRepo.manager.findOne(ProjectEntity, {
        where: { refId: projectRefId },
      });
      const assigned = (project?.independentCertifiers ?? []).some(
        (id) => String(id) === String(user.companyId)
      );
      if (assigned) return;
      throw new ForbiddenException(
        this.helperService.formatReqMessagesString("user.userUnAUth", [])
      );
    }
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
