// The overall social and environmental risk category of a project, as screened under UNDP's
// Social and Environmental Screening Procedure (SESP).
//
// Collected twice, and kept apart on purpose: the PDD carries what the project developer
// screened, the Validation Report carries what the independent certifier confirmed. The two may
// differ, and neither is final - the final overall risk is derived later, once the Monitoring
// and Verification reports also carry screening data.
//
// NOT A POSTGRES ENUM. These values land inside DocumentEntity.content, a jsonb column, so
// unlike SesStandard this needs no rename-old/create-new/ALTER COLUMN migration dance to
// change. Older documents keep whatever string they were written with, so a rename still
// rewrites history's meaning - add rather than rename.
//
// PER-COUNTRY CUSTOMIZATION POINT. Labels are not stored: they live in
// web/public/locales/i18n/{PDD,validationReport}/en.json under "riskCategory".
export enum OverallRiskCategory {
  LOW = "Low",
  MODERATE = "Moderate",
  SUBSTANTIAL = "Substantial",
  HIGH = "High",
}
