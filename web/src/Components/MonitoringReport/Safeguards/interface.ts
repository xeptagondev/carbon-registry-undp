import { RiskIndicatorUnit } from '../../../Definitions/Enums/riskProfileTemplate';
import {
  AssessmentRating,
  EvidenceDocType,
  EvidenceProducer,
  EvidenceVisibility,
  MeasureStatus,
  MeasureTiming,
  RiskSignificance,
  SesItemOrigin,
  SesRiskCategorySource,
} from '../../../Definitions/Enums/projectSafeguards';

// What GET riskProfileTemplate/activeProfile returns: the sector's published library, with the
// links that let the form suggest measures and indicators FOR a chosen risk.
//
// profileAvailable: false is the "no template to load - create your own" signal, and is a normal
// answer rather than an error - a sector whose library has not been published yet.
export interface SafeguardsProfileActivity {
  code: string;
  name: string;
  description?: string;
}

export interface SafeguardsProfileRisk {
  code: string;
  description: string;
  activityCode: string;
  sesStandards: string[];
  // Codes of the measures and indicators the registry suggested for this risk. The indicator
  // list is in the registry's own order, and its first entry is the one pre-selected.
  measureCodes: string[];
  indicatorCodes: string[];
}

export interface SafeguardsProfileMeasure {
  code: string;
  description: string;
}

export interface SafeguardsProfileIndicator {
  code: string;
  description: string;
  unit?: RiskIndicatorUnit;
  type?: string;
  target?: string;
  criteria?: { fail?: string; needsWork?: string; pass?: string };
  meansOfVerification: string[];
  sexDisaggregated?: boolean;
  dataSourceHint?: string;
}

export interface SafeguardsProfile {
  profileAvailable: boolean;
  sector: string;
  templateId: string | null;
  templateVersionId: string | null;
  templateVersionNumber: number | null;
  activities: SafeguardsProfileActivity[];
  risks: SafeguardsProfileRisk[];
  measures: SafeguardsProfileMeasure[];
  indicators: SafeguardsProfileIndicator[];
}

// ----------------------------------------------------------------- form shape
//
// What the Form.List fields hold while the developer is filling the step in. Distinct from the
// payload: a picker holds a code or the OTHER sentinel, and the submit step turns that into an
// origin plus either a code or free text.

export interface SafeguardsEvidenceFields {
  docType?: EvidenceDocType;
  title?: string;
  // Antd Upload's fileList while editing; a storage key once saved and read back.
  file?: any;
  externalUrl?: string;
  evidenceDate?: any;
  producedBy?: EvidenceProducer;
  visibility?: EvidenceVisibility;
}

export interface SafeguardsMeasureFields {
  // A profile measure's code, or OTHER_OPTION.
  measureCode?: string;
  customText?: string;
  // responsibleEntity holds the chosen value directly, including OTHER_OPTION itself while the
  // picker shows it selected; customResponsibleEntity carries the developer's own wording and is
  // resolved into responsibleEntity at submit time, since the column is a plain varchar.
  responsibleEntity?: string;
  customResponsibleEntity?: string;
  timing?: MeasureTiming;
  // timing is a fixed enum and cannot hold free text - customTiming is the developer's own
  // schedule, written only when timing is MeasureTiming.OTHER.
  customTiming?: string;
  budgetRef?: string;
  status?: MeasureStatus;
}

export interface SafeguardsIndicatorFields {
  indicatorCode?: string;
  customText?: string;
  // Which of the risk's measures this indicator is scoped to, by position.
  measureSeq?: number;
  unit?: RiskIndicatorUnit;
  target?: string;
  valueThisPeriod?: string;
  meansOfVerification?: string;
  evidenceUrl?: string;
  evidenceDate?: any;
  producedBy?: EvidenceProducer;
  visibility?: EvidenceVisibility;
  selfRating?: AssessmentRating;
  // Read-only, from the profile: the bands the value is read against.
  criteria?: { fail?: string; needsWork?: string; pass?: string };
  // Identifies the row this indicator was projected to, so a later verification can attach
  // its verdict to it. Carried through the register, never shown.
  indicatorId?: string;
}

export interface SafeguardsRiskFields {
  activityCode?: string;
  // The developer's own wording when activityCode is the Other sentinel.
  customActivityText?: string;
  // A profile risk's code, or OTHER_OPTION.
  riskCode?: string;
  customText?: string;
  sesStandards?: string[];
  impact?: number;
  probability?: number;
  significance?: RiskSignificance;
  rationale?: string;
  measures?: SafeguardsMeasureFields[];
  indicators?: SafeguardsIndicatorFields[];
  // As indicatorId: the projected row a later verification's verdict attaches to.
  riskId?: string;
}

export interface SafeguardsFormFields {
  sector?: string;
  overallRiskCategory?: string;
  screeningDocument?: any;
  risks?: SafeguardsRiskFields[];
  // Verification Report only.
}

// What the step hands the stepper, matching SesRegisterPayload on the backend.
export interface SafeguardsRegisterPayload {
  sector?: string;
  overallRiskCategory?: string;
  riskCategorySource?: SesRiskCategorySource;
  screeningDocument?: string[];
  templateId?: string | null;
  templateVersionId?: string | null;
  templateVersionNumber?: number | null;
  profileAvailable?: boolean;
  risks: {
    origin: SesItemOrigin;
    profileRiskCode?: string;
    profileActivityCode?: string;
    activityText?: string;
    statement: string;
    sesStandards?: string[];
    impact?: number;
    probability?: number;
    significance?: RiskSignificance;
    rationale?: string;
    measures: any[];
    indicators: any[];
  }[];
}

// The Monitoring Report's own register: the developer filling the period in, or reading back
// what they filed. The Verification Report keeps its own copy of this whole tree under
// VerificationReport/Safeguards - deliberately, so the two can diverge without one breaking the
// other. Nothing here knows about the certifier's verdicts; those live only in that copy.
export type SafeguardsFormMode = 'edit' | 'view';
