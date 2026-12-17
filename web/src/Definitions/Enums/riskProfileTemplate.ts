// Mirrors backend/services/libs/shared/src/enum/risk.profile.*.enum.ts and
// ses.standard.enum.ts. Kept in step by hand, as every other controlled vocabulary in
// Definitions/Enums is: the values are what the API sends and accepts, so a divergence
// shows up as a dropdown that saves nothing.

export enum RiskProfileVersionStatus {
  DRAFT = "Draft",
  ACTIVE = "Active",
  SUPERSEDED = "Superseded",
}

export enum RiskProfileItemStatus {
  ACTIVE = "Active",
  ARCHIVED = "Archived",
}

// The values are what the API sends back, not screaming case: the backend enum of the same
// name is Title Case, and these are compared directly against itemType and linkedToType on a
// queue entry. They were mirrored in the wrong case, so every comparison was false and the
// review dialog fell through to its measure default for all four kinds.
export enum RiskProfileItemType {
  ACTIVITY = "Activity",
  RISK = "Risk",
  MEASURE = "Measure",
  INDICATOR = "Indicator",
}

export enum RiskProfileReviewStatus {
  PENDING = "Pending",
  ADDED = "Added",
  REJECTED = "Rejected",
}

export enum RiskIndicatorUnit {
  PERCENTAGE = "%",
  COUNT = "#",
  YES_NO = "Yes/No",
  RATIO = "Ratio",
  TEXT = "Text",
}

// Scoring shape of an indicator's criteria. All three bands are offered for either
// type; only the requirement differs - a progressive indicator must carry needsWork,
// a pass_fail one may. Enforced server-side; the dialog marks the field required to
// match.
export enum RiskIndicatorType {
  PASS_FAIL = "pass_fail",
  PROGRESSIVE = "progressive",
}

// Per-country customization point, like the backend enum it mirrors. Adding a value here
// without adding it to the backend enum produces a dropdown option the API rejects.
//
// STORED AS CODES, NOT LABELS - mirrors the backend's ses.standard.enum.ts exactly. Use
// SES_STANDARD_LABELS below to render a human label; never render the enum value itself.
export enum SesStandard {
  LEAVE_NO_ONE_BEHIND = "P-LNOB",
  HUMAN_RIGHTS = "P-HR",
  GENDER_EQUALITY = "P-GEWE",
  SUSTAINABILITY_AND_RESILIENCE = "P-SR",
  ACCOUNTABILITY = "P-ACC",
  S1_BIODIVERSITY = "S1",
  S2_CLIMATE_AND_DISASTER = "S2",
  S3_COMMUNITY_HEALTH = "S3",
  S4_CULTURAL_HERITAGE = "S4",
  S5_DISPLACEMENT = "S5",
  S6_INDIGENOUS_PEOPLES = "S6",
  S7_LABOUR = "S7",
  S8_POLLUTION = "S8",
  CARBON_RIGHTS = "CM-RIGHTS",
  BENEFIT_SHARING = "CM-BENEFITS",
  STAKEHOLDER_ENGAGEMENT = "R-STAKE",
  SCREENING_AND_ASSESSMENT = "R-SCREEN",
}

// Display labels, keyed by the stored code. Prefer the i18n keys under
// riskProfileTemplate:sesStandardLabel.<enumMemberName> wherever a t() call is available;
// this map exists for the few call sites that build options outside of render.
export const SES_STANDARD_LABELS: Record<SesStandard, string> = {
  [SesStandard.LEAVE_NO_ONE_BEHIND]: "Leave no one behind",
  [SesStandard.HUMAN_RIGHTS]: "Human rights",
  [SesStandard.GENDER_EQUALITY]: "Gender equality",
  [SesStandard.SUSTAINABILITY_AND_RESILIENCE]: "Sustainability and resilience",
  [SesStandard.ACCOUNTABILITY]: "Accountability",
  [SesStandard.S1_BIODIVERSITY]: "S1 Biodiversity",
  [SesStandard.S2_CLIMATE_AND_DISASTER]: "S2 Climate and disaster risk",
  [SesStandard.S3_COMMUNITY_HEALTH]: "S3 Community health",
  [SesStandard.S4_CULTURAL_HERITAGE]: "S4 Cultural heritage",
  [SesStandard.S5_DISPLACEMENT]: "S5 Displacement",
  [SesStandard.S6_INDIGENOUS_PEOPLES]: "S6 Indigenous Peoples",
  [SesStandard.S7_LABOUR]: "S7 Labour and working conditions",
  [SesStandard.S8_POLLUTION]: "S8 Pollution prevention",
  [SesStandard.CARBON_RIGHTS]: "Carbon rights",
  [SesStandard.BENEFIT_SHARING]: "Benefit sharing",
  [SesStandard.STAKEHOLDER_ENGAGEMENT]: "Stakeholder engagement",
  [SesStandard.SCREENING_AND_ASSESSMENT]: "Screening and assessment",
};

export const RISK_PROFILE_VERSION_STATUS_COLORS: Record<string, string> = {
  [RiskProfileVersionStatus.DRAFT]: "orange",
  [RiskProfileVersionStatus.ACTIVE]: "green",
  [RiskProfileVersionStatus.SUPERSEDED]: "default",
};

export const RISK_PROFILE_REVIEW_STATUS_COLORS: Record<string, string> = {
  [RiskProfileReviewStatus.PENDING]: "gold",
  [RiskProfileReviewStatus.ADDED]: "green",
  [RiskProfileReviewStatus.REJECTED]: "red",
};

// The four tabs of the editor, in the order they are shown. `kind` is the path segment the
// API uses; `codePrefix` is only for the empty-state hint.
export const RISK_PROFILE_ITEM_KINDS = [
  { kind: "activity", type: RiskProfileItemType.ACTIVITY, codePrefix: "A" },
  { kind: "risk", type: RiskProfileItemType.RISK, codePrefix: "R" },
  { kind: "measure", type: RiskProfileItemType.MEASURE, codePrefix: "M" },
  { kind: "indicator", type: RiskProfileItemType.INDICATOR, codePrefix: "SES" },
] as const;

export type RiskProfileItemKind =
  (typeof RISK_PROFILE_ITEM_KINDS)[number]["kind"];

// Suggestions for an indicator's means of verification, offered in the add/edit and
// review dialogs. SES itself defines no controlled list, so these are the evidence types
// this registry has found it actually asks for - a starting point, not a restriction:
// both controls are free-text tag selects, so anything can be typed instead.
//
// PER-COUNTRY CUSTOMIZATION POINT. Nothing is stored by reference to this list - an
// indicator holds the plain strings - so editing it only changes what is suggested next,
// and never what existing indicators already carry.
export const MEANS_OF_VERIFICATION_SUGGESTIONS: string[] = [
  "Map screenshots",
  "Project shapefiles / KML",
  "Land registry extracts",
  "Signed FPIC forms",
  "Consultation records",
  "Community meeting minutes",
  "Attendance lists",
  "Excluded-area register (shapefiles)",
  "GRM procedure",
  "GRM website, app or hotline records",
  "GRM register",
  "SESP",
  "ESIA / ESMP",
  "Monitoring reports",
  "Gender data repository",
  "Project website",
  "Published rights document",
  "Legal opinion",
  "Meeting minutes",
  "Survey",
  "Benefit-sharing plan",
  "Disbursement records",
  "Committee minutes",
  "Participation lists",
  "Training materials",
  "Dissemination material",
  "GBV measures / code of conduct",
  "Participant data repository",
  "Onboarding records",
  "Gender action plan",
  "Training logs",
  "IPM plan",
  "SOP documents",
  "Farmer survey",
  "Worker survey",
  "Labour inspection reports",
  "Payment database",
  "Reconciliation reports",
  "Payment records",
  "Registry or website screenshots",
  "Monitoring report",
  "Third-party audit",
  "Community validation",
  "Survey results",
  "Geo-tagged photos",
];
