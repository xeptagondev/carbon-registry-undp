// How serious one individual safeguards risk is, after the project developer has rated its
// impact and probability.
//
// Four tiers, deliberately the same words as OverallRiskCategory - and deliberately a separate
// enum. OverallRiskCategory is a property of the PROJECT, screened once under SESP and carried
// on the PDD and Validation Report. This is a property of a single RISK inside one monitoring
// period's register, and many of them roll up into one project category. Collapsing the two
// would make "the project is Substantial" and "this risk is Substantial" the same column, and
// the register's whole point is to show how the second produces the first.
//
// Stored as a Postgres enum on project_ses_risk.significance, so renaming a value needs the
// rename-old/create-new/ALTER COLUMN USING dance - see
// src/migrations/1787600000000-CaSubmittedStatusAndEntitySubmission.ts. Adding is safe.
//
// PER-COUNTRY CUSTOMIZATION POINT. Labels live in
// web/public/locales/i18n/safeguardsRegister/en.json under "significance".
export enum RiskSignificance {
  LOW = "Low",
  MODERATE = "Moderate",
  SUBSTANTIAL = "Substantial",
  HIGH = "High",
}
