/* eslint-disable @typescript-eslint/no-explicit-any */
import { OverallRiskCategory } from '../../Definitions/Enums/overallRiskCategory';
import { RiskSignificance } from '../../Definitions/Enums/projectSafeguards';

// Shared bits of the Risk Register and the Risk Profile behind it.

// One colour per tier, used for both the project's overall category and a single risk's
// significance - they are different concepts over the same four words, and a reader scanning
// the page should not have to learn two colour scales.
export const CATEGORY_TAG_COLOR: Record<string, string> = {
  [OverallRiskCategory.LOW]: 'green',
  [OverallRiskCategory.MODERATE]: 'orange',
  [OverallRiskCategory.SUBSTANTIAL]: 'volcano',
  [OverallRiskCategory.HIGH]: 'red',
};

// The same four colours as hex, for the places antd's preset names cannot reach: a Tag takes a
// preset name, a Checkbox's tick box only takes CSS. Kept beside the map above so the filter
// boxes and the pills they filter can never drift apart.
//
// Values are antd v4's own presets - green, orange, volcano, red - so a Tag and a Checkbox of
// the same category render the identical colour.
export const CATEGORY_HEX: Record<string, string> = {
  [OverallRiskCategory.LOW]: '#52c41a',
  [OverallRiskCategory.MODERATE]: '#fa8c16',
  [OverallRiskCategory.SUBSTANTIAL]: '#fa541c',
  [OverallRiskCategory.HIGH]: '#f5222d',
};

export const SIGNIFICANCE_ORDER: RiskSignificance[] = [
  RiskSignificance.LOW,
  RiskSignificance.MODERATE,
  RiskSignificance.SUBSTANTIAL,
  RiskSignificance.HIGH,
];

// The rating one risk is held to: the certifier's where they gave one, the developer's
// otherwise. Mirrors finalSignificance in
// backend/services/libs/shared/src/constants/risk.significance.matrix.ts, which is what the
// stored overall category is rolled up from - so the header's tiers and the category above
// them are counting the same thing.
export const finalSignificance = (risk: any): RiskSignificance | undefined =>
  risk?.validatorSignificance ?? risk?.significance;

// "Low 1 · Moderate 3 · Substantial 1" in the profile header. Computed from the risks rather
// than stored: the record carries only the rolled-up category, and an unrated risk must not be
// counted into any tier.
export const countBySignificance = (risks: any[] = []): { value: RiskSignificance; count: number }[] =>
  SIGNIFICANCE_ORDER.map((value) => ({
    value,
    count: risks.filter((risk) => finalSignificance(risk) === value).length,
  })).filter((entry) => entry.count > 0);

// Whether a certifier has filed anything at all against this version.
//
// A version that never reached verification and a version a certifier passed over read the same
// on the page - every verdict field empty - so the header says which it is. Any one verdict is
// enough: the certifier files them all in one submission.
export const hasVerification = (record: any): boolean => {
  if (!record) return false;
  if (record.remarks) return true;
  return (record.risks ?? []).some(
    (risk: any) =>
      risk?.validatorSignificance ||
      risk?.validatorComment ||
      (risk?.indicators ?? []).some(
        (indicator: any) => indicator?.vvbRating || indicator?.vvbComment
      )
  );
};

// A bigint column arrives from node-postgres as a string, so it is parsed before formatting -
// new Date(string) would read it as a date format and come back Invalid Date.
export const formatDate = (value?: number | string): string =>
  value ? new Date(Number(value)).toLocaleDateString() : '';

export const formatDateTime = (value?: number | string): string =>
  value ? new Date(Number(value)).toLocaleString() : '';
