// Mirrors backend/services/libs/shared/src/enum/overall.risk.category.enum.ts. Kept in step by
// hand, as every other controlled vocabulary in Definitions/Enums is: the values are what the
// API stores verbatim in the document's jsonb, so a divergence shows up as a dropdown that
// saves a category nothing else can read back.
//
// The project's overall social and environmental risk under UNDP's SESP. Collected on the PDD
// (the developer's screening) and again on the Validation Report (the certifier's confirmed
// category). The two are stored separately and may differ.

export enum OverallRiskCategory {
  LOW = 'Low',
  MODERATE = 'Moderate',
  SUBSTANTIAL = 'Substantial',
  HIGH = 'High',
}

// Lowest to highest, the order the Select offers them in. The label is an i18n key suffix under
// "riskCategory" in the PDD and validationReport namespaces, not the stored value.
export const OVERALL_RISK_CATEGORY_OPTIONS: {
  value: OverallRiskCategory;
  labelKey: string;
}[] = [
  { value: OverallRiskCategory.LOW, labelKey: 'riskCategory.low' },
  { value: OverallRiskCategory.MODERATE, labelKey: 'riskCategory.moderate' },
  { value: OverallRiskCategory.SUBSTANTIAL, labelKey: 'riskCategory.substantial' },
  { value: OverallRiskCategory.HIGH, labelKey: 'riskCategory.high' },
];
