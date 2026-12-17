// Mirrors backend/services/libs/shared/src/enum/project.ses.enum.ts and
// .../risk.significance.enum.ts. Kept in step by hand, as every other controlled vocabulary in
// Definitions/Enums is: the values are what the API stores verbatim in the register's enum
// columns, so a divergence shows up as a dropdown that saves a value the database rejects.
//
// The project-side safeguards risk register, built on the Monitoring Report and reviewed on the
// Verification Report.

// How serious one risk is, after the developer rates its impact and probability. Four tiers,
// the same words as OverallRiskCategory and deliberately a separate concept: that one is a
// property of the PROJECT, this one of a single risk inside one period's register.
export enum RiskSignificance {
  LOW = 'Low',
  MODERATE = 'Moderate',
  SUBSTANTIAL = 'Substantial',
  HIGH = 'High',
}

// Whether a row came from the sector's published template or was typed as "Other". Custom rows
// are what the registry's review queue consumes.
export enum SesItemOrigin {
  PROFILE = 'Profile',
  CUSTOM = 'Custom',
}

export enum SesRiskState {
  ACTIVE = 'Active',
  CLOSED = 'Closed',
  ARCHIVED = 'Archived',
}

export enum MeasureStatus {
  PLANNED = 'Planned',
  IN_PROGRESS = 'InProgress',
  DONE = 'Done',
}

// When a measure is carried out, relative to the project's own schedule rather than to calendar
// dates - a developer reports "before construction", not a quarter.
export enum MeasureTiming {
  BEFORE_IMPLEMENTATION = 'BeforeImplementation',
  AT_ONBOARDING = 'AtOnboarding',
  ONGOING = 'Ongoing',
  EACH_SEASON = 'EachSeason',
  QUARTERLY = 'Quarterly',
  ANNUALLY = 'Annually',
  BEFORE_FIRST_PAYMENT = 'BeforeFirstPayment',
  OTHER = 'Other',
}

export enum EvidenceDocType {
  SESP = 'SESP',
  ESMP = 'ESMP',
  SEP = 'SEP',
  GRM = 'GRM',
  BSP = 'BSP',
  FPIC = 'FPIC',
  REPORT = 'Report',
  OTHER = 'Other',
}

// Who produced a piece of evidence. Matters for weighting it: a developer's own photograph and a
// third party's audit are not equivalent proof of the same indicator.
export enum EvidenceProducer {
  PROJECT_DEVELOPER = 'ProjectDeveloper',
  THIRD_PARTY = 'ThirdParty',
  COMMUNITY = 'Community',
  GOVERNMENT = 'Government',
  INDEPENDENT_CERTIFIER = 'IndependentCertifier',
}

// Who may see a piece of evidence once the record is submitted. Restricted covers documents that
// name individuals - grievance records and FPIC minutes routinely do.
export enum EvidenceVisibility {
  PUBLIC = 'Public',
  AUTHORIZED = 'Authorized',
  RESTRICTED = 'Restricted',
}

// A verdict against an indicator's criteria bands. NotAssessed exists so that "not looked at"
// and "looked at and acceptable" are never the same stored value.
export enum AssessmentRating {
  PASS = 'Pass',
  NEEDS_WORK = 'NeedsWork',
  FAIL = 'Fail',
  NOT_ASSESSED = 'NotAssessed',
}

// Where a record's overall risk category came from, so the register can tell a category carried
// over from the PDD from one the developer typed because their PDD predates the screening step.
export enum SesRiskCategorySource {
  PDD = 'Pdd',
  VALIDATION = 'Validation',
  DEVELOPER = 'Developer',
}

// The value every picker stores for "not in the profile - I will type my own". Not a backend
// enum value: the form swaps it for origin: Custom plus free text before submitting.
export const OTHER_OPTION = '__other__';

// ----------------------------------------------------------------- option lists
//
// Lowest to highest / first to last, in the order the Select offers them. Each label is an i18n
// key suffix in the safeguardsRegister namespace, not the stored value.

export const RISK_SIGNIFICANCE_OPTIONS: { value: RiskSignificance; labelKey: string }[] = [
  { value: RiskSignificance.LOW, labelKey: 'significance.low' },
  { value: RiskSignificance.MODERATE, labelKey: 'significance.moderate' },
  { value: RiskSignificance.SUBSTANTIAL, labelKey: 'significance.substantial' },
  { value: RiskSignificance.HIGH, labelKey: 'significance.high' },
];

export const MEASURE_TIMING_OPTIONS: { value: MeasureTiming; labelKey: string }[] = [
  { value: MeasureTiming.BEFORE_IMPLEMENTATION, labelKey: 'measureTiming.beforeImplementation' },
  { value: MeasureTiming.AT_ONBOARDING, labelKey: 'measureTiming.atOnboarding' },
  { value: MeasureTiming.ONGOING, labelKey: 'measureTiming.ongoing' },
  { value: MeasureTiming.EACH_SEASON, labelKey: 'measureTiming.eachSeason' },
  { value: MeasureTiming.QUARTERLY, labelKey: 'measureTiming.quarterly' },
  { value: MeasureTiming.ANNUALLY, labelKey: 'measureTiming.annually' },
  { value: MeasureTiming.BEFORE_FIRST_PAYMENT, labelKey: 'measureTiming.beforeFirstPayment' },
  { value: MeasureTiming.OTHER, labelKey: 'measureTiming.other' },
];

export const MEASURE_STATUS_OPTIONS: { value: MeasureStatus; labelKey: string }[] = [
  { value: MeasureStatus.PLANNED, labelKey: 'measureStatusOption.planned' },
  { value: MeasureStatus.IN_PROGRESS, labelKey: 'measureStatusOption.inProgress' },
  { value: MeasureStatus.DONE, labelKey: 'measureStatusOption.done' },
];

// Who carries a management measure. Deliberately NOT a database enum: these are the country's
// own institutions, and project_ses_measure.responsibleEntity stays a varchar so a deployment
// can change this list without a migration. Per CLAUDE.md, controlled vocabularies under
// Definitions/Enums are a per-country customisation point - replace this list, not the column.
//
// The value is the stored English string; the label is translated for display.
export const MEASURE_RESPONSIBLE_OPTIONS: { value: string; labelKey: string }[] = [
  { value: 'UNDP', labelKey: 'responsibleEntity.undp' },
  { value: 'EPA', labelKey: 'responsibleEntity.epa' },
  { value: 'GIDA', labelKey: 'responsibleEntity.gida' },
  { value: 'PMU', labelKey: 'responsibleEntity.pmu' },
  { value: 'Water user associations', labelKey: 'responsibleEntity.waterUserAssociations' },
  { value: 'Monitoring firm', labelKey: 'responsibleEntity.monitoringFirm' },
  { value: 'CSIR', labelKey: 'responsibleEntity.csir' },
  { value: 'Other', labelKey: 'responsibleEntity.other' },
];

export const EVIDENCE_PRODUCER_OPTIONS: { value: EvidenceProducer; labelKey: string }[] = [
  { value: EvidenceProducer.PROJECT_DEVELOPER, labelKey: 'evidenceProducer.projectDeveloper' },
  { value: EvidenceProducer.THIRD_PARTY, labelKey: 'evidenceProducer.thirdParty' },
  { value: EvidenceProducer.COMMUNITY, labelKey: 'evidenceProducer.community' },
  { value: EvidenceProducer.GOVERNMENT, labelKey: 'evidenceProducer.government' },
  {
    value: EvidenceProducer.INDEPENDENT_CERTIFIER,
    labelKey: 'evidenceProducer.independentCertifier',
  },
];

export const EVIDENCE_VISIBILITY_OPTIONS: { value: EvidenceVisibility; labelKey: string }[] = [
  { value: EvidenceVisibility.PUBLIC, labelKey: 'evidenceVisibility.public' },
  { value: EvidenceVisibility.AUTHORIZED, labelKey: 'evidenceVisibility.authorized' },
  { value: EvidenceVisibility.RESTRICTED, labelKey: 'evidenceVisibility.restricted' },
];

// The certifier's three bands, in the order the criteria are shown beside them. NotAssessed is
// not offered: leaving an indicator unrated is how a certifier records "not assessed", and an
// explicit option alongside Pass invites it to be chosen as a non-answer.
export const ASSESSMENT_RATING_OPTIONS: { value: AssessmentRating; labelKey: string }[] = [
  { value: AssessmentRating.FAIL, labelKey: 'rating.fail' },
  { value: AssessmentRating.NEEDS_WORK, labelKey: 'rating.needsWork' },
  { value: AssessmentRating.PASS, labelKey: 'rating.pass' },
];

// 1-5 on both axes, as the form offers them.
export const RISK_RATING_OPTIONS: number[] = [1, 2, 3, 4, 5];
