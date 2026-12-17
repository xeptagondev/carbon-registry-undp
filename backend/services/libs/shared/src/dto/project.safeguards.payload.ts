import { ProjectSectorEnum } from "../enum/project.sector.enum";
import { OverallRiskCategory } from "../enum/overall.risk.category.enum";
import { SesStandard } from "../enum/ses.standard.enum";
import { RiskSignificance } from "../enum/risk.significance.enum";
import { RiskIndicatorType, RiskIndicatorUnit } from "../enum/risk.indicator.enum";
import {
  AssessmentRating,
  EvidenceDocType,
  EvidenceProducer,
  EvidenceVisibility,
  MeasureStatus,
  MeasureTiming,
  SesItemOrigin,
  SesRiskCategorySource,
  SesRiskState,
} from "../enum/project.ses.enum";

// The shape of the `safeguards` object inside a Monitoring or Verification Report's payload.
//
// INTERFACES, NOT class-validator DTOs, and deliberately so. A report arrives as
// BaseDocumentDto.data, typed `any`, and the nested steps never reach class-validator - the same
// reason validateOverallRiskCategory exists as a hand-written check in
// document-management.service.ts rather than as a decorator. These interfaces are what the
// projection reads against; ProjectSafeguardsValidator is what actually guards the values.
// Writing them as @IsNotEmpty()-decorated classes would look like validation while performing
// none, which is worse than not pretending.
//
// Every field is optional except the text that identifies a row, because the form lets a
// developer submit a partially filled register and the register has to be able to show it as
// partially filled rather than reject the report.

export interface SesEvidencePayload {
  docType?: EvidenceDocType;
  title?: string;
  // A bare storage key by the time this is projected: createMonitoringReport uploads the file
  // and rewrites this field with what the file handler returned, exactly as the appendix and
  // baseline uploads do.
  storageKey?: string;
  externalUrl?: string;
  fileHash?: string;
  evidenceDate?: number;
  producedBy?: EvidenceProducer;
  visibility?: EvidenceVisibility;
}

export interface SesIndicatorPayload {
  origin?: SesItemOrigin;
  profileIndicatorCode?: string;
  // Which of the risk's measures this indicator is scoped to, by the measure's position in the
  // same payload. Resolved to a measureId after the measures are written, because the client has
  // no ids to send - it is composing a register that does not exist yet.
  measureSeq?: number;
  text?: string;
  unit?: RiskIndicatorUnit;
  type?: RiskIndicatorType;
  target?: string;
  baseline?: string;
  criteria?: { fail?: string; needsWork?: string; pass?: string };
  meansOfVerification?: string;
  dataSource?: string;
  responsibility?: string;
  disaggregation?: string[];
  valueThisPeriod?: string;
  selfRating?: AssessmentRating;
  evidence?: SesEvidencePayload[];
}

export interface SesMeasurePayload {
  origin?: SesItemOrigin;
  profileMeasureCode?: string;
  text?: string;
  responsibleEntity?: string;
  timing?: MeasureTiming;
  // The developer's own wording when timing is MeasureTiming.OTHER.
  customTiming?: string;
  budgetRef?: string;
  status?: MeasureStatus;
  evidence?: SesEvidencePayload[];
}

export interface SesRiskPayload {
  origin?: SesItemOrigin;
  profileRiskCode?: string;
  profileActivityCode?: string;
  activityText?: string;
  statement?: string;
  sesStandards?: SesStandard[];
  impact?: number;
  probability?: number;
  // The developer's own choice. The matrix's suggestion is computed server-side and stored
  // beside it; a suggestion sent by the client is ignored, so a patched form cannot rewrite
  // what the grid proposed.
  significance?: RiskSignificance;
  rationale?: string;
  state?: SesRiskState;
  measures?: SesMeasurePayload[];
  indicators?: SesIndicatorPayload[];
  evidence?: SesEvidencePayload[];
}

// What the Monitoring Report's safeguards step submits.
export interface SesRegisterPayload {
  // Echoed by the form but NOT trusted: the projection takes the sector from the project
  // record, because the sector decides which library was loaded and the register must agree
  // with the project about what was screened.
  sector?: ProjectSectorEnum;
  overallRiskCategory?: OverallRiskCategory;
  riskCategorySource?: SesRiskCategorySource;
  screeningDocument?: string | string[];
  screeningDocumentTitle?: string;
  screeningDate?: number;
  templateId?: string;
  templateVersionId?: string;
  templateVersionNumber?: number;
  profileAvailable?: boolean;
  monitoringPeriodNo?: number;
  periodStart?: number;
  periodEnd?: number;
  risks?: SesRiskPayload[];
}

// What the Verification Report's safeguards step submits: the certifier's verdicts on a register
// somebody else already submitted. No register content of its own - the step renders the
// developer's rows read-only, so re-sending them would only create a second version of the
// truth to reconcile.
export interface SesIndicatorRatingPayload {
  indicatorId?: string;
  rating?: AssessmentRating;
  comment?: string;
}

// The certifier's verdict on one risk as a whole - the client ER's ProjectRisk
// .validatorReview. Only status and comment travel: by and at are taken from the
// authenticated certifier and the submission clock, never from the client, so a verdict
// cannot be filed under somebody else's name or backdated.
export interface SesRiskReviewPayload {
  riskId?: string;
  // The certifier's own significance for the risk, in the developer's vocabulary - not the
  // indicator's pass/fail. A risk is rated for how serious it is, not for meeting criteria.
  significance?: RiskSignificance;
  comment?: string;
}

export interface SesVerificationPayload {
  remarks?: string;
  indicatorRatings?: SesIndicatorRatingPayload[];
  riskReviews?: SesRiskReviewPayload[];
}
