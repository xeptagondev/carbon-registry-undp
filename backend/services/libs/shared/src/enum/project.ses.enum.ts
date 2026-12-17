// The project-side safeguards register's own vocabularies, in one file because the feature
// reads them together: a record has a status and names the report it came from, the rows
// inside it carry an origin and a state, the evidence attached to them carries a type and a
// visibility, and a reviewer's verdict carries a scope and a rating.
//
// RiskSignificance stays in risk.significance.enum.ts and SesStandard in ses.standard.enum.ts -
// both are per-country customization points with their own history, not internal state
// machines.

// Lifecycle of one register record. A record is written at report submit and never edited in
// place: a correction after rejection writes a new record and supersedes this one, so the
// register can always show what was actually submitted at each step.
//
// Returned means the certifier sent the monitoring report back; the register must stop
// charting such a record as live. Superseded means a later revision of the same monitoring
// cycle replaced it.
export enum SesRecordStatus {
  SUBMITTED = "Submitted",
  ACCEPTED = "Accepted",
  RETURNED = "Returned",
  SUPERSEDED = "Superseded",
}

// Whether a risk, measure or indicator row came out of the sector's published Risk Profile
// Template or was typed by the developer as "Other".
//
// Custom rows are what the review queue consumes: every Custom row is enqueued for the
// registry to fold back into the library. Profile rows carry the template code they came
// from, which is what makes cross-period and cross-project grouping possible - see the
// "no carry-forward" limitation noted on the register's query service.
export enum SesItemOrigin {
  PROFILE = "Profile",
  CUSTOM = "Custom",
}

// Where a risk stands at the end of the monitoring period it was reported in. Only Active
// risks roll up into the record's derived risk category.
export enum SesRiskState {
  ACTIVE = "Active",
  CLOSED = "Closed",
  ARCHIVED = "Archived",
}

// Progress of one management measure in the period being reported.
export enum MeasureStatus {
  PLANNED = "Planned",
  IN_PROGRESS = "InProgress",
  DONE = "Done",
}

// When a management measure is carried out, relative to the project's own schedule rather
// than to calendar dates - a developer reports "before construction", not a quarter.
//
// PER-COUNTRY CUSTOMIZATION POINT. Labels live in
// web/public/locales/i18n/safeguardsRegister/en.json under "measureTiming".
export enum MeasureTiming {
  BEFORE_IMPLEMENTATION = "BeforeImplementation",
  AT_ONBOARDING = "AtOnboarding",
  ONGOING = "Ongoing",
  EACH_SEASON = "EachSeason",
  QUARTERLY = "Quarterly",
  ANNUALLY = "Annually",
  BEFORE_FIRST_PAYMENT = "BeforeFirstPayment",
  OTHER = "Other",
}

// What a piece of evidence hangs off. The register attaches evidence at four levels: the
// screening document to the record, supporting documents to a risk or a measure, and the
// means-of-verification file or link to the indicator it substantiates.
export enum EvidenceOwnerScope {
  RECORD = "Record",
  RISK = "Risk",
  MEASURE = "Measure",
  INDICATOR = "Indicator",
}

// The kind of safeguards document a piece of evidence is. The acronyms are UNDP's:
// SESP screening, Environmental and Social Management Plan, Stakeholder Engagement Plan,
// Grievance Redress Mechanism, Benefit Sharing Plan, Free Prior and Informed Consent.
//
// PER-COUNTRY CUSTOMIZATION POINT.
export enum EvidenceDocType {
  SESP = "SESP",
  ESMP = "ESMP",
  SEP = "SEP",
  GRM = "GRM",
  BSP = "BSP",
  FPIC = "FPIC",
  REPORT = "Report",
  OTHER = "Other",
}

// Who produced a piece of evidence. Matters for weighting it: a developer's own photograph
// and a third party's audit are not equivalent proof of the same indicator.
//
// PER-COUNTRY CUSTOMIZATION POINT.
export enum EvidenceProducer {
  PROJECT_DEVELOPER = "ProjectDeveloper",
  THIRD_PARTY = "ThirdParty",
  COMMUNITY = "Community",
  GOVERNMENT = "Government",
  INDEPENDENT_CERTIFIER = "IndependentCertifier",
}

// Who may see a piece of evidence once the record is submitted. Restricted covers documents
// that name individuals - grievance records and FPIC minutes routinely do - which is why
// this is a per-document decision the developer makes, not a project-wide setting.
export enum EvidenceVisibility {
  PUBLIC = "Public",
  AUTHORIZED = "Authorized",
  RESTRICTED = "Restricted",
}

// What one reviewer verdict is about. Record scope carries the overall Remarks note and has
// no rating; Indicator scope carries the per-indicator rating the certifier gives against the
// profile's criteria bands. Risk scope is not written by any UI yet - it exists so a per-risk
// review can be added as a new row type rather than as a migration.
export enum AssessmentScope {
  RECORD = "Record",
  RISK = "Risk",
  INDICATOR = "Indicator",
}

// A verdict against an indicator's criteria bands. The same three bands an indicator carries
// (fail / needsWork / pass), plus NotAssessed for an indicator the reviewer passed over, so
// "not looked at" and "looked at and acceptable" are never the same stored value.
//
// Also used for the developer's own selfRating on the indicator row.
export enum AssessmentRating {
  PASS = "Pass",
  NEEDS_WORK = "NeedsWork",
  FAIL = "Fail",
  NOT_ASSESSED = "NotAssessed",
}

// Which report a register record or a reviewer verdict was filed with.
//
// PDD and ValidationReport are reserved: the pre-authorisation register is a later step, and
// cycleNumber 0 is kept free for it. Today only MonitoringReport writes records and only
// VerificationReport writes assessments.
export enum SesSourceReportType {
  PDD = "PDD",
  VALIDATION_REPORT = "ValidationReport",
  MONITORING_REPORT = "MonitoringReport",
  VERIFICATION_REPORT = "VerificationReport",
}

// Where a record's overall risk category came from. The PDD's screening is carried forward
// where there is one; projects whose PDD predates safeguards screening let the developer pick,
// and the register must be able to tell a carried-over category from a typed-in one.
export enum SesRiskCategorySource {
  PDD = "Pdd",
  VALIDATION = "Validation",
  DEVELOPER = "Developer",
}
