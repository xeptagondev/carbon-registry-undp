import { finalSignificance } from "../constants/risk.significance.matrix";
import { RiskSignificance } from "../enum/risk.significance.enum";

// The dashboard's Safeguards (SES) Risk Summary, aggregated from EVERY register version that has
// not been superseded - the live revision of each monitoring cycle, which includes a returned
// one. Risks are tallied across all of those versions; a PROJECT is counted once, in the highest
// category among its versions. Kept apart from AnalyticsService as a pure function so the
// counting rules can be specced without a database.
//
// Counts only. The card is shown to every role over the whole portfolio, so nothing here may
// name or reference a project.

export const NOT_RATED = "NotRated";
export const UNKNOWN_SECTOR = "Other";

export type SesTierCounts = Record<RiskSignificance | typeof NOT_RATED, number>;

export interface SesSectorCounts extends SesTierCounts {
  sector: string;
  total: number;
}

export interface SesRiskSummary {
  totalProjects: number;
  // Distinct projects with at least one counted version.
  projectsWithRegister: number;
  // One count per project, so this adds up to projectsWithRegister.
  byCategory: SesTierCounts;
  bySector: SesSectorCounts[];
}

export interface SesRegisterRow {
  recordId: string;
  projectRefId: string;
  sector?: string | null;
  derivedRiskCategory?: string | null;
  overallRiskCategory?: string | null;
}

export interface SesRiskRow {
  recordId: string;
  significance?: RiskSignificance | null;
  validatorSignificance?: RiskSignificance | null;
}

const TIERS = Object.values(RiskSignificance) as string[];

const emptyCounts = (): SesTierCounts => ({
  [RiskSignificance.LOW]: 0,
  [RiskSignificance.MODERATE]: 0,
  [RiskSignificance.SUBSTANTIAL]: 0,
  [RiskSignificance.HIGH]: 0,
  [NOT_RATED]: 0,
});

// A stored value outside the four tiers (a legacy string, say) is counted as unrated rather
// than dropped, so the tiers always add up to the total beside them.
const tierOf = (value?: string | null): keyof SesTierCounts =>
  value && TIERS.includes(value) ? (value as RiskSignificance) : NOT_RATED;

// NOT_RATED ranks below every real tier (-1), then Low..High in enum order.
const rank = (tier: keyof SesTierCounts): number =>
  tier === NOT_RATED ? -1 : TIERS.indexOf(tier);

export const buildSesRiskSummary = (
  totalProjects: number,
  registers: SesRegisterRow[],
  risks: SesRiskRow[]
): SesRiskSummary => {
  const sectorOf = new Map<string, string>();
  // The highest category among a project's counted versions. A rated tier always beats
  // NOT_RATED, so an unrated version never hides a rated one.
  const projectTier = new Map<string, keyof SesTierCounts>();

  for (const register of registers) {
    // The same COALESCE the Risk Register column and its category filter use: what the risks
    // rolled up to, else what the screening said.
    const tier = tierOf(register.derivedRiskCategory ?? register.overallRiskCategory);
    const current = projectTier.get(register.projectRefId);
    if (!current || rank(tier) > rank(current)) projectTier.set(register.projectRefId, tier);
    sectorOf.set(register.recordId, register.sector || UNKNOWN_SECTOR);
  }

  const byCategory = emptyCounts();
  projectTier.forEach((tier) => {
    byCategory[tier] += 1;
  });

  const sectors = new Map<string, SesSectorCounts>();
  for (const risk of risks) {
    // Only the risks of a counted version are tallied; anything else passed in is ignored rather
    // than trusted, so a superseded revision can never inflate the chart.
    const sector = sectorOf.get(risk.recordId);
    if (!sector) continue;

    if (!sectors.has(sector)) sectors.set(sector, { sector, total: 0, ...emptyCounts() });
    const counts = sectors.get(sector);
    const significance = finalSignificance({
      significance: risk.significance ?? undefined,
      validatorSignificance: risk.validatorSignificance ?? undefined,
    });
    counts[tierOf(significance)] += 1;
    counts.total += 1;
  }

  return {
    totalProjects,
    projectsWithRegister: projectTier.size,
    byCategory,
    bySector: [...sectors.values()].sort(
      (a, b) => b.total - a.total || a.sector.localeCompare(b.sector)
    ),
  };
};

// Per project, for the project list's two safeguards columns. The same rules as the dashboard:
// over every version that is not superseded, the category is the highest among them and the
// risk count is the sum of their risks. A project with no counted version is absent from the
// result; one whose versions are all unrated maps to a null category.
export interface SesProjectRisk {
  overallRiskCategory: RiskSignificance | null;
  riskCount: number;
}

export interface SesProjectVersionRow extends SesRegisterRow {
  riskCount?: number | null;
}

export const buildSesRiskByProject = (
  versions: SesProjectVersionRow[]
): Record<string, SesProjectRisk> => {
  const tiers = new Map<string, keyof SesTierCounts>();
  const counts = new Map<string, number>();

  for (const version of versions) {
    const tier = tierOf(version.derivedRiskCategory ?? version.overallRiskCategory);
    const current = tiers.get(version.projectRefId);
    if (!current || rank(tier) > rank(current)) tiers.set(version.projectRefId, tier);
    counts.set(
      version.projectRefId,
      (counts.get(version.projectRefId) ?? 0) + (Number(version.riskCount) || 0)
    );
  }

  const result: Record<string, SesProjectRisk> = {};
  tiers.forEach((tier, projectRefId) => {
    result[projectRefId] = {
      overallRiskCategory: tier === NOT_RATED ? null : (tier as RiskSignificance),
      riskCount: counts.get(projectRefId) ?? 0,
    };
  });
  return result;
};
