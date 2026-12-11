// The Risk Profile Template's own vocabularies, in one file because the feature reads
// them together: a template version has a status, the items inside it have a type and a
// status of their own, and an entry in the review queue has a status and names the
// report it came from. SesStandard stays in ses.standard.enum.ts - it is a per-country
// customization point with its own history, not an internal state machine.

// Lifecycle of a template version. One Draft and one Active at a time per template;
// publishing supersedes the version it replaces.
export enum RiskProfileVersionStatus {
  DRAFT = "Draft",
  ACTIVE = "Active",
  SUPERSEDED = "Superseded",
}

// Which of the four item tables a row belongs to. Used where one code path serves all
// four - code allocation, the audit trail - rather than as a column on the items.
export enum RiskProfileItemType {
  ACTIVITY = "Activity",
  RISK = "Risk",
  MEASURE = "Measure",
  INDICATOR = "Indicator",
}

// An item is never deleted from a published version, only archived, so earlier versions
// stay readable. Archived items are hidden unless the editor asks for them.
export enum RiskProfileItemStatus {
  ACTIVE = "Active",
  ARCHIVED = "Archived",
}

// What a reviewer did with a suggestion in the review queue. Added and Rejected both
// name a decision; an entry folded into a draft that is later discarded returns to
// Pending, so the next draft can take it.
export enum RiskProfileReviewStatus {
  PENDING = "Pending",
  ADDED = "Added",
  REJECTED = "Rejected",
}

// Where a queued suggestion was submitted from.
export enum RiskProfileSourceReportType {
  PDD = "PDD",
  MONITORING_REPORT = "MonitoringReport",
}
