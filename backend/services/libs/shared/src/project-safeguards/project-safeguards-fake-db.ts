import { ProjectSectorEnum } from "../enum/project.sector.enum";
import { OverallRiskCategory } from "../enum/overall.risk.category.enum";
import { SesStandard } from "../enum/ses.standard.enum";
import { RiskSignificance } from "../enum/risk.significance.enum";
import { RiskIndicatorType, RiskIndicatorUnit } from "../enum/risk.indicator.enum";
import {
  AssessmentRating,
  AssessmentScope,
  EvidenceDocType,
  EvidenceProducer,
  EvidenceVisibility,
  MeasureStatus,
  MeasureTiming,
  SesItemOrigin,
  SesRiskCategorySource,
} from "../enum/project.ses.enum";
import { registerPartialUnique } from "../risk-profile-template/risk-profile-fake-db";
import { ProjectSesRecord } from "../entities/project.ses.record.entity";
import { ProjectSesAssessment } from "../entities/project.ses.assessment.entity";
import { CompanyRole } from "../enum/company.role.enum";
import { Role } from "../casl/role.enum";
import {
  SesRegisterPayload,
  SesSourceContextLike,
} from "./project-safeguards-fixture.types";

// Fixtures for the project-side safeguards register specs.
//
// The in-memory store itself lives in risk-profile-fake-db.ts and is shared, because step 2 is
// the review queue's only producer: a spec that submits a register and then asserts on what was
// queued has to see both halves in one store.
//
// Test-only: excluded from the build in tsconfig.build.json alongside the spec files it serves.

export const PROJECT_REF = "PRJ-001";
export const MONITORING_DOC = 5001;
export const VERIFICATION_DOC = 7001;

export const pdAdmin: any = {
  id: 11,
  name: "developer admin",
  companyId: 21,
  companyRole: CompanyRole.PROJECT_DEVELOPER,
  role: Role.Admin,
};

export const icAdmin: any = {
  id: 12,
  name: "certifier admin",
  companyId: 22,
  companyRole: CompanyRole.INDEPENDENT_CERTIFIER,
  role: Role.Admin,
};

// The context addDocument hands the projection. cycleNumber comes from activityVersion, so a
// spec exercising the version ladder varies that and nothing else.
export function context(overrides: Partial<SesSourceContextLike> = {}): any {
  return {
    projectRefId: PROJECT_REF,
    projectName: "Cookstoves Vanuatu",
    companyId: pdAdmin.companyId,
    sector: ProjectSectorEnum.AGRICULTURE,
    activityId: 301,
    activityVersion: 1,
    sourceDocumentRefId: MONITORING_DOC,
    sourceDocumentVersion: 1,
    ...overrides,
  };
}

// A register as the form submits it: one profile-sourced risk carrying one profile measure and
// one profile indicator with a file evidence, plus one risk the developer typed themselves with
// an "Other" measure and an "Other" indicator. Both halves matter - the first is what trends and
// grouping are built on, the second is what the review queue consumes.
export function registerPayload(
  overrides: Partial<SesRegisterPayload> = {}
): SesRegisterPayload {
  return {
    sector: ProjectSectorEnum.AGRICULTURE,
    overallRiskCategory: OverallRiskCategory.SUBSTANTIAL,
    riskCategorySource: SesRiskCategorySource.PDD,
    screeningDocument: ["documents/sesp_PRJ-001.pdf"],
    screeningDate: 1760000000000,
    templateId: "tpl-agri",
    templateVersionId: "ver-1",
    templateVersionNumber: 7,
    profileAvailable: true,
    monitoringPeriodNo: 1,
    periodStart: 1735689600000,
    periodEnd: 1767225600000,
    risks: [
      {
        origin: SesItemOrigin.PROFILE,
        profileRiskCode: "R01",
        profileActivityCode: "A1",
        activityText: "Land preparation",
        statement: "Loss of access to grazing land for pastoralist households",
        sesStandards: [SesStandard.S5_DISPLACEMENT, SesStandard.LEAVE_NO_ONE_BEHIND],
        impact: 4,
        probability: 3,
        significance: RiskSignificance.SUBSTANTIAL,
        rationale: "Two of eleven villages border the project boundary.",
        measures: [
          {
            origin: SesItemOrigin.PROFILE,
            profileMeasureCode: "M01",
            text: "Negotiate seasonal access corridors with affected households",
            responsibleEntity: "Community liaison officer",
            timing: MeasureTiming.BEFORE_IMPLEMENTATION,
            status: MeasureStatus.IN_PROGRESS,
          },
        ],
        indicators: [
          {
            origin: SesItemOrigin.PROFILE,
            profileIndicatorCode: "SES1",
            measureSeq: 1,
            text: "Share of affected households with a signed access agreement",
            unit: RiskIndicatorUnit.PERCENTAGE,
            type: RiskIndicatorType.PROGRESSIVE,
            target: "100%",
            criteria: { fail: "<50%", needsWork: "50-89%", pass: ">=90%" },
            meansOfVerification: "Signed agreements register",
            // Prose, as real reported values are. The chartable number is parsed out of it.
            valueThisPeriod: "22% (164 of 738 farmers geolocated)",
            selfRating: AssessmentRating.NEEDS_WORK,
            evidence: [
              {
                docType: EvidenceDocType.REPORT,
                title: "Access agreements register Q4",
                storageKey: "documents/agreements_q4.pdf",
                evidenceDate: 1767225600000,
                producedBy: EvidenceProducer.PROJECT_DEVELOPER,
                visibility: EvidenceVisibility.AUTHORIZED,
              },
            ],
          },
        ],
      },
      {
        origin: SesItemOrigin.CUSTOM,
        statement: "Seasonal labour influx straining the village water point",
        sesStandards: [SesStandard.S3_COMMUNITY_HEALTH],
        impact: 3,
        probability: 2,
        significance: RiskSignificance.MODERATE,
        measures: [
          {
            origin: SesItemOrigin.CUSTOM,
            text: "Fund a second borehole before the planting season",
            responsibleEntity: "Project engineer",
            timing: MeasureTiming.EACH_SEASON,
          },
        ],
        indicators: [
          {
            origin: SesItemOrigin.CUSTOM,
            text: "Litres per person per day available at the village water point",
            unit: RiskIndicatorUnit.COUNT,
            target: "20",
            valueThisPeriod: "14",
          },
        ],
      },
    ],
    ...overrides,
  };
}

// The two partial unique indexes project_ses carries. They exist only in
// 1788200000000-ProjectSafeguardsRegister.ts, because TypeORM decorators cannot express a
// WHERE clause - so without registering them here the harness would happily hold two current
// revisions of one cycle while Postgres rejects the write. Keep these in step with the
// migration; they are the only copy the specs see.
registerPartialUnique({
  entity: ProjectSesRecord,
  name: "UQ_project_ses_one_latest_per_cycle",
  columns: ["projectRefId", "cycleNumber"],
  where: (r) => r.isLatest === true,
});

registerPartialUnique({
  entity: ProjectSesAssessment,
  name: "UQ_project_ses_assessment_record_scope",
  columns: ["sourceDocumentRefId", "sourceDocumentVersion"],
  where: (r) => r.scope === AssessmentScope.RECORD,
});

// ----------------------------------------------------------------- register feed stub
//
// The Risk Register's feed reads a Postgres VIEW (DISTINCT ON over the record table, joined to
// the project) through a query builder that uses ILIKE, IN and = ANY. None of that is something
// an in-memory store can honestly imitate: a hand-rolled match would assert that the harness
// agrees with itself, not that the SQL is right. The view's behaviour is covered end to end
// instead - see tests/e2e/article6/safeguards-register.spec.ts.
//
// What IS worth asserting is the shape of the query the service builds: that a certifier gets an
// assignment condition, that the category filter coalesces, that an unlisted sort key is
// refused. So the stub records every fragment and parameter and hands back a fixed page.
export interface RecordedQuery {
  where: string[];
  params: Record<string, any>;
  order?: { col: string; dir: string };
  offset?: number;
  limit?: number;
}

export function registerRepoStub(rows: any[] = [], total = 0) {
  const recorded: RecordedQuery = { where: [], params: {} };

  const builder: any = {
    where: (sql: string, params: any = {}) => builder.andWhere(sql, params),
    andWhere: (sql: string, params: any = {}) => {
      recorded.where.push(sql);
      Object.assign(recorded.params, params);
      return builder;
    },
    orderBy: (col: string, dir: string) => {
      recorded.order = { col, dir };
      return builder;
    },
    offset: (n: number) => {
      recorded.offset = n;
      return builder;
    },
    limit: (n: number) => {
      recorded.limit = n;
      return builder;
    },
    getManyAndCount: async () => [rows, total],
  };

  return {
    recorded,
    createQueryBuilder: () => builder,
  } as any;
}
