import { RiskSignificance } from "../enum/risk.significance.enum";

// The impact x probability grid that suggests a significance for a safeguards risk.
//
// ADVISORY ONLY. suggestSignificance() is computed at submit and stored on
// project_ses_risk.suggestedSignificance alongside the developer's own choice in
// .significance, and it NEVER prefills the field. A screening judgement is the developer's to
// make and the certifier's to challenge; a grid that silently filled it in would turn a policy
// decision into a default nobody revisits, and the register could no longer show where a
// developer deliberately departed from the matrix.
//
// AWAITING CLIENT SIGN-OFF. The exact UNDP SESP grid is a policy input; the bands below are
// this implementation's proposal, not a published table. They are written as one function
// with no other logic so the client's grid can replace it wholesale. Two cells to raise at
// sign-off, because they are where this reading is least obviously right:
//   - impact 5, probability 1-2 lands on Substantial rather than High: a catastrophic but
//     very unlikely impact.
//   - impact 4, probability 1 lands on Low (raw score 4): a severe impact at the lowest
//     probability. Many SESP-derived grids floor a high-impact row at Moderate instead.
// Both follow from the bands as specified, so they are left as specified rather than quietly
// adjusted - but they are the first thing a reviewer will point at.

export const RISK_RATING_MIN = 1;
export const RISK_RATING_MAX = 5;

// True when a value is an integer within the 1-5 the form offers. Used by submit-time payload
// validation, which is the only thing standing between a hand-rolled API call and a rating the
// grid cannot be evaluated against - the report payload is untyped jsonb and never reaches
// class-validator.
export const isValidRiskRating = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= RISK_RATING_MIN &&
  value <= RISK_RATING_MAX;

// The proposed bands, in priority order. This function is the specification: the grid below is
// generated from it, so the documented rule and the table can never drift apart.
//
//   High        impact 5 with probability >= 3, or raw score >= 20
//   Substantial impact 5, or raw score 12-19, or (impact >= 4 and probability >= 3)
//   Moderate    raw score 6-11
//   Low         everything else
const evaluate = (impact: number, probability: number): RiskSignificance => {
  const score = impact * probability;

  if ((impact === 5 && probability >= 3) || score >= 20) {
    return RiskSignificance.HIGH;
  }

  if (impact === 5 || (score >= 12 && score <= 19) || (impact >= 4 && probability >= 3)) {
    return RiskSignificance.SUBSTANTIAL;
  }

  if (score >= 6 && score <= 11) {
    return RiskSignificance.MODERATE;
  }

  return RiskSignificance.LOW;
};

// Rows are impact 1-5, columns probability 1-5: RISK_SIGNIFICANCE_MATRIX[impact - 1][probability - 1].
// Generated from evaluate() so the UI and the docs can render the grid without restating it.
export const RISK_SIGNIFICANCE_MATRIX: RiskSignificance[][] = Array.from(
  { length: RISK_RATING_MAX },
  (_, impactIndex) =>
    Array.from({ length: RISK_RATING_MAX }, (_, probabilityIndex) =>
      evaluate(impactIndex + 1, probabilityIndex + 1)
    )
);

// Returns undefined rather than a default for an unratable pair, so a risk the developer left
// unrated carries no suggestion either. A suggestion invented from missing input would read on
// the register exactly like one the grid actually produced.
export const suggestSignificance = (
  impact: unknown,
  probability: unknown
): RiskSignificance | undefined => {
  if (!isValidRiskRating(impact) || !isValidRiskRating(probability)) {
    return undefined;
  }

  return evaluate(impact, probability);
};

// Highest-wins ordering, for rolling a record's risks up into one category and for sorting.
export const RISK_SIGNIFICANCE_ORDER: Record<RiskSignificance, number> = {
  [RiskSignificance.LOW]: 1,
  [RiskSignificance.MODERATE]: 2,
  [RiskSignificance.SUBSTANTIAL]: 3,
  [RiskSignificance.HIGH]: 4,
};

// The most serious significance among the ratings given. Undefined when nothing was rated - a
// record of entirely unrated risks has no derived category, which is not the same as Low.
export const highestSignificance = (
  ratings: (RiskSignificance | null | undefined)[]
): RiskSignificance | undefined => {
  let highest: RiskSignificance | undefined;

  for (const rating of ratings) {
    if (!rating || RISK_SIGNIFICANCE_ORDER[rating] === undefined) {
      continue;
    }
    if (!highest || RISK_SIGNIFICANCE_ORDER[rating] > RISK_SIGNIFICANCE_ORDER[highest]) {
      highest = rating;
    }
  }

  return highest;
};

// The rating that counts for one risk: the certifier's where they gave one, the developer's
// otherwise.
//
// THE VALIDATOR'S VERDICT IS FINAL. The developer rates each risk when they file the register
// and the certifier may revise that rating on the Verification Report; where the two differ,
// the certifier's is the one the project is held to. Both are kept on the row - the departure
// is itself reviewable - so "which one counts" has to be stated in exactly one place rather
// than decided again by every reader.
//
// A risk the certifier passed over keeps the developer's rating, which is not the same as the
// certifier agreeing with it; it means nobody overrode it.
export const finalSignificance = (risk: {
  significance?: RiskSignificance;
  validatorSignificance?: RiskSignificance;
}): RiskSignificance | undefined => risk?.validatorSignificance ?? risk?.significance;
