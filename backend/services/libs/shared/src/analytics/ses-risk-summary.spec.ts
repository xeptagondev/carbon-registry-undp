import { RiskSignificance } from "../enum/risk.significance.enum";
import { buildSesRiskByProject, buildSesRiskSummary, NOT_RATED } from "./ses-risk-summary";

const { LOW, MODERATE, SUBSTANTIAL, HIGH } = RiskSignificance;

describe("buildSesRiskSummary", () => {
  it("counts distinct projects against the total project count", () => {
    const summary = buildSesRiskSummary(
      7,
      [
        { recordId: "a1", projectRefId: "P1", sector: "Energy", derivedRiskCategory: LOW },
        { recordId: "a2", projectRefId: "P1", sector: "Energy", derivedRiskCategory: HIGH },
        { recordId: "b", projectRefId: "P2", sector: "Energy", derivedRiskCategory: LOW },
      ],
      []
    );
    expect(summary.totalProjects).toBe(7);
    expect(summary.projectsWithRegister).toBe(2);
  });

  it("counts a project once, in the highest category among its versions", () => {
    const summary = buildSesRiskSummary(
      1,
      [
        { recordId: "c1", projectRefId: "P1", derivedRiskCategory: LOW },
        { recordId: "c2", projectRefId: "P1", derivedRiskCategory: HIGH },
      ],
      []
    );
    expect(summary.byCategory[LOW]).toBe(0);
    expect(summary.byCategory[HIGH]).toBe(1);
    expect(summary.projectsWithRegister).toBe(1);
  });

  it("does not let an unrated version hide a rated one of the same project", () => {
    const summary = buildSesRiskSummary(
      1,
      [
        { recordId: "d1", projectRefId: "P1", derivedRiskCategory: null, overallRiskCategory: null },
        { recordId: "d2", projectRefId: "P1", derivedRiskCategory: LOW },
      ],
      []
    );
    expect(summary.byCategory[LOW]).toBe(1);
    expect(summary.byCategory[NOT_RATED]).toBe(0);
  });

  it("falls back to the screened category, and counts a version with neither as not rated", () => {
    const summary = buildSesRiskSummary(
      3,
      [
        {
          recordId: "a",
          projectRefId: "P1",
          derivedRiskCategory: SUBSTANTIAL,
          overallRiskCategory: LOW,
        },
        {
          recordId: "b",
          projectRefId: "P2",
          derivedRiskCategory: null,
          overallRiskCategory: MODERATE,
        },
        { recordId: "c", projectRefId: "P3", derivedRiskCategory: null, overallRiskCategory: null },
      ],
      []
    );
    expect(summary.byCategory).toEqual({
      [LOW]: 0,
      [MODERATE]: 1,
      [SUBSTANTIAL]: 1,
      [HIGH]: 0,
      [NOT_RATED]: 1,
    });
  });

  it("takes the certifier's significance over the developer's, and counts unrated risks", () => {
    const summary = buildSesRiskSummary(
      1,
      [{ recordId: "a", projectRefId: "P1", sector: "Agriculture", derivedRiskCategory: HIGH }],
      [
        { recordId: "a", significance: LOW, validatorSignificance: HIGH },
        { recordId: "a", significance: MODERATE },
        { recordId: "a" },
      ]
    );
    expect(summary.bySector).toEqual([
      {
        sector: "Agriculture",
        total: 3,
        [LOW]: 0,
        [MODERATE]: 1,
        [SUBSTANTIAL]: 0,
        [HIGH]: 1,
        [NOT_RATED]: 1,
      },
    ]);
  });

  it("adds up the risks of every counted version of a sector", () => {
    const summary = buildSesRiskSummary(
      1,
      [
        { recordId: "v1", projectRefId: "P1", sector: "Transport" },
        { recordId: "v2", projectRefId: "P1", sector: "Transport" },
      ],
      [
        { recordId: "v1", significance: LOW },
        { recordId: "v2", significance: HIGH },
        { recordId: "v2", significance: MODERATE },
      ]
    );
    expect(summary.bySector).toHaveLength(1);
    expect(summary.bySector[0].total).toBe(3);
  });

  it("groups risks by the register's sector, largest first, with a missing sector as Other", () => {
    const summary = buildSesRiskSummary(
      3,
      [
        { recordId: "a", projectRefId: "P1", sector: "Waste" },
        { recordId: "b", projectRefId: "P2", sector: "Energy" },
        { recordId: "c", projectRefId: "P3", sector: null },
      ],
      [
        { recordId: "a", significance: LOW },
        { recordId: "b", significance: LOW },
        { recordId: "b", significance: HIGH },
        { recordId: "c", significance: LOW },
      ]
    );
    expect(summary.bySector.map((row) => [row.sector, row.total])).toEqual([
      ["Energy", 2],
      ["Other", 1],
      ["Waste", 1],
    ]);
  });

  it("ignores risks of versions that were not passed in as counted, such as superseded ones", () => {
    const summary = buildSesRiskSummary(
      1,
      [{ recordId: "live", projectRefId: "P1", sector: "Energy" }],
      [
        { recordId: "live", significance: LOW },
        { recordId: "superseded", significance: HIGH },
      ]
    );
    expect(summary.bySector).toHaveLength(1);
    expect(summary.bySector[0].total).toBe(1);
    expect(summary.bySector[0][HIGH]).toBe(0);
  });
});

describe("buildSesRiskByProject", () => {
  it("takes the highest category and sums the risks across a project's versions", () => {
    const result = buildSesRiskByProject([
      { recordId: "a1", projectRefId: "P1", derivedRiskCategory: LOW, riskCount: 1 },
      { recordId: "a2", projectRefId: "P1", derivedRiskCategory: HIGH, riskCount: 2 },
      { recordId: "b1", projectRefId: "P2", overallRiskCategory: MODERATE, riskCount: 3 },
    ]);
    expect(result).toEqual({
      P1: { overallRiskCategory: HIGH, riskCount: 3 },
      P2: { overallRiskCategory: MODERATE, riskCount: 3 },
    });
  });

  it("gives a null category when no version is rated, and still counts the risks", () => {
    const result = buildSesRiskByProject([
      { recordId: "c1", projectRefId: "P3", derivedRiskCategory: null, riskCount: 2 },
    ]);
    expect(result.P3).toEqual({ overallRiskCategory: null, riskCount: 2 });
  });

  it("leaves out projects that have no counted version", () => {
    expect(buildSesRiskByProject([])).toEqual({});
  });
});
