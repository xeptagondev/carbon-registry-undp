// The controlled vocabulary a risk is tagged with on the Risk Profile Template.
//
// Drawn from UNDP's Social and Environmental Standards: the five Programming Principles
// and the eight Project-Level Standards, plus the two carbon-market concerns a national
// registry has to track under Article 6 and two SES process requirements.
//
// STORED AS CODES, NOT LABELS. The enum value is what lands in Postgres, so a code keeps
// re-wording the display text free - the label lives in
// web/public/locales/i18n/riskProfileTemplate/en.json under "sesStandardLabel". Changing
// a value here still needs the rename-old/create-new/ALTER COLUMN USING dance, because
// TypeORM wraps each migration in a transaction and a newly added enum value cannot be
// used in the same transaction that adds it. See
// src/migrations/1787600000000-CaSubmittedStatusAndEntitySubmission.ts.
//
// PER-COUNTRY CUSTOMIZATION POINT.
export enum SesStandard {
  // Programming Principles.
  LEAVE_NO_ONE_BEHIND = "P-LNOB",
  HUMAN_RIGHTS = "P-HR",
  GENDER_EQUALITY = "P-GEWE",
  SUSTAINABILITY_AND_RESILIENCE = "P-SR",
  ACCOUNTABILITY = "P-ACC",

  // Project-Level Standards.
  S1_BIODIVERSITY = "S1",
  S2_CLIMATE_AND_DISASTER = "S2",
  S3_COMMUNITY_HEALTH = "S3",
  S4_CULTURAL_HERITAGE = "S4",
  S5_DISPLACEMENT = "S5",
  S6_INDIGENOUS_PEOPLES = "S6",
  S7_LABOUR = "S7",
  S8_POLLUTION = "S8",

  // Carbon-market specific, outside the UNDP SES proper.
  CARBON_RIGHTS = "CM-RIGHTS",
  BENEFIT_SHARING = "CM-BENEFITS",

  // SES process requirements rather than principles or standards, hence the R- prefix.
  STAKEHOLDER_ENGAGEMENT = "R-STAKE",
  SCREENING_AND_ASSESSMENT = "R-SCREEN",
}
