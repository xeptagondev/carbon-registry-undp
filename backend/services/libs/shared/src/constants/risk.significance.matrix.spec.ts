import { RiskSignificance } from "../enum/risk.significance.enum";
import {
  RISK_SIGNIFICANCE_MATRIX,
  highestSignificance,
  isValidRiskRating,
  suggestSignificance,
} from "./risk.significance.matrix";

// The full 5x5 grid, written out as the table a reviewer will actually argue about.
//
// The point of asserting every cell rather than spot-checking is that this grid is AWAITING
// CLIENT SIGN-OFF: when the client's own table replaces it, this spec is the diff. A row that
// changes shows up as a named failing cell rather than as a quietly different dashboard.

const L = RiskSignificance.LOW;
const M = RiskSignificance.MODERATE;
const S = RiskSignificance.SUBSTANTIAL;
const H = RiskSignificance.HIGH;

// Rows are impact 1-5, columns probability 1-5.
const EXPECTED: RiskSignificance[][] = [
  /* impact 1 */ [L, L, L, L, L],
  /* impact 2 */ [L, L, M, M, M],
  /* impact 3 */ [L, M, M, S, S],
  /* impact 4 */ [L, M, S, S, H],
  /* impact 5 */ [S, S, H, H, H],
];

describe("suggestSignificance", () => {
  for (let impact = 1; impact <= 5; impact += 1) {
    for (let probability = 1; probability <= 5; probability += 1) {
      const expected = EXPECTED[impact - 1][probability - 1];
      it(`impact ${impact} x probability ${probability} -> ${expected}`, () => {
        expect(suggestSignificance(impact, probability)).toBe(expected);
      });
    }
  }

  it("returns undefined rather than a default for an unratable pair", () => {
    // A risk the developer left unrated carries no suggestion either: one invented from missing
    // input would read on the register exactly like one the grid produced.
    expect(suggestSignificance(undefined, 3)).toBeUndefined();
    expect(suggestSignificance(3, undefined)).toBeUndefined();
    expect(suggestSignificance(null, null)).toBeUndefined();
  });

  it("returns undefined for a rating outside the 1-5 the form offers", () => {
    expect(suggestSignificance(0, 3)).toBeUndefined();
    expect(suggestSignificance(6, 3)).toBeUndefined();
    expect(suggestSignificance(3, 11)).toBeUndefined();
    expect(suggestSignificance(2.5, 3)).toBeUndefined();
    expect(suggestSignificance("4", 3)).toBeUndefined();
  });
});

describe("RISK_SIGNIFICANCE_MATRIX", () => {
  it("is generated from the same rule suggestSignificance applies", () => {
    // The grid and the function cannot drift: the first is built from the second.
    expect(RISK_SIGNIFICANCE_MATRIX).toEqual(EXPECTED);
  });
});

describe("isValidRiskRating", () => {
  it("accepts the integers 1 to 5", () => {
    expect([1, 2, 3, 4, 5].every(isValidRiskRating)).toBe(true);
  });

  it("rejects everything else", () => {
    expect([0, 6, -1, 2.5, "3", null, undefined, {}].some(isValidRiskRating)).toBe(false);
  });
});

describe("highestSignificance", () => {
  it("returns the most serious rating given", () => {
    expect(highestSignificance([L, S, M])).toBe(S);
    expect(highestSignificance([M, H, S])).toBe(H);
  });

  it("ignores unrated entries rather than treating them as Low", () => {
    expect(highestSignificance([undefined, M, null])).toBe(M);
  });

  it("returns undefined when nothing was rated", () => {
    // Not Low: a record of entirely unrated risks has no derived category, and calling it Low
    // puts a reassuring value on a dashboard nobody chose.
    expect(highestSignificance([])).toBeUndefined();
    expect(highestSignificance([undefined, null])).toBeUndefined();
  });
});
