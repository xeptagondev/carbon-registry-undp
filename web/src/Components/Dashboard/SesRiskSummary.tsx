import { FC, useEffect, useState } from 'react';
import { Col, Row, Skeleton, Tooltip } from 'antd';
import { InfoCircle } from 'react-bootstrap-icons';
import { useConnection } from '../../Context/ConnectionContext/connectionContext';
import { API_PATHS } from '../../Config/apiConfig';

// The dashboard's Safeguards (SES) Risk Summary: portfolio-level counts over each project's
// latest risk register version. Counts only - the endpoint names no project - so it is shown to
// every role, and it is not driven by the dashboard's date and sector filters.

type Tier = 'Low' | 'Moderate' | 'Substantial' | 'High' | 'NotRated';

type TierCounts = Record<Tier, number>;

interface SesRiskSummaryResponse {
  totalProjects: number;
  projectsWithRegister: number;
  byCategory: TierCounts;
  bySector: (TierCounts & { sector: string; total: number })[];
}

// Shared by the category bars and the stacked sector bars so one colour always means one tier.
const SES_SIGNIFICANCE_COLORS: Record<Tier, string> = {
  Low: '#FDD5AE',
  Moderate: '#F6A458',
  Substantial: '#E8672E',
  High: '#B3261E',
  NotRated: '#D9D9D9',
};

const CATEGORY_TIERS: Tier[] = ['Low', 'Moderate', 'Substantial', 'High'];
const STACK_TIERS: Tier[] = [...CATEGORY_TIERS, 'NotRated'];

const tierLabelKey = (tier: Tier) => `risk${tier}`;

type Translate = (key: string, options?: Record<string, unknown>) => string;

export const SesRiskSummary: FC<{ t: Translate }> = ({ t }) => {
  const { get } = useConnection();
  const [summary, setSummary] = useState<SesRiskSummaryResponse>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await get(API_PATHS.GET_SES_RISK_SUMMARY);
        if (!cancelled) setSummary(response?.data);
      } catch (e) {
        // Nothing else on the dashboard waits on this card, so a failed read does not raise a
        // toast - but it is shown in the card, because a card that silently disappears cannot
        // be told apart from one that was never added.
        console.log('Error in getting SES risk summary', e);
        const err = e as { status?: number; message?: string };
        if (!cancelled) {
          setError([err?.status, err?.message].filter(Boolean).join(' ') || 'Request failed');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) {
    return (
      <div className="statistics-and-pie-card">
        <div className="ses-risk-summary">
          <Skeleton active />
        </div>
      </div>
    );
  }
  if (!summary) {
    return (
      <div className="statistics-and-pie-card">
        <div className="ses-risk-summary">
          <div className="ses-title">{t('sesRiskSummary')}</div>
          <div className="ses-basis">{t('sesRiskSummaryLoadFailed')}</div>
          {error && <div className="ses-basis">{error}</div>}
        </div>
      </div>
    );
  }

  const atRisk = summary.byCategory.Substantial + summary.byCategory.High;
  const maxCategory = Math.max(...CATEGORY_TIERS.map((tier) => summary.byCategory[tier]), 1);
  const maxSector = Math.max(...summary.bySector.map((row) => row.total), 1);

  return (
    <div className="statistics-and-pie-card">
      <div className="ses-risk-summary">
        <div className="ses-header">
          <div className="ses-title">
            <span>{t('sesRiskSummary')}</span>
            <Tooltip arrowPointAtCenter placement="bottomRight" title={t('sesRiskSummaryTooltip')}>
              <InfoCircle color="#000000" size={15} />
            </Tooltip>
          </div>
          <div className="ses-basis">{t('sesRiskSummaryBasis')}</div>
        </div>

        <Row gutter={[16, 16]}>
          <Col xs={24} md={12}>
            <div className="ses-tile">
              <div className="ses-tile-label">{t('projectsWithRiskRegister')}</div>
              <div className="ses-tile-value">{summary.projectsWithRegister}</div>
              <div className="ses-tile-sub">
                {t('ofNProjects', { count: summary.totalProjects })}
              </div>
            </div>
          </Col>
          <Col xs={24} md={12}>
            <div className="ses-tile">
              <div className="ses-tile-label">{t('projectsAtSubstantialOrHigh')}</div>
              <div className="ses-tile-value">{atRisk}</div>
              <div className="ses-tile-sub">
                {t('substantialHighBreakdown', {
                  substantial: summary.byCategory.Substantial,
                  high: summary.byCategory.High,
                })}
              </div>
            </div>
          </Col>

          <Col xs={24} lg={10}>
            <div className="ses-chart-card">
              <div className="ses-chart-title">{t('projectsByOverallRiskCategory')}</div>
              {CATEGORY_TIERS.map((tier) => (
                <div className="ses-bar-row" key={tier}>
                  <div className="ses-bar-label">{t(tierLabelKey(tier))}</div>
                  <div className="ses-bar-track">
                    <div
                      className="ses-bar-fill"
                      style={{
                        width: `${(summary.byCategory[tier] / maxCategory) * 100}%`,
                        backgroundColor: SES_SIGNIFICANCE_COLORS[tier],
                      }}
                    />
                  </div>
                  <div className="ses-bar-count">{summary.byCategory[tier]}</div>
                </div>
              ))}
              <div className="ses-footnote">
                {t('nProjectsWithRiskRegister', { count: summary.projectsWithRegister })}
              </div>
            </div>
          </Col>

          <Col xs={24} lg={14}>
            <div className="ses-chart-card">
              <div className="ses-chart-title">{t('risksBySectorAndSignificance')}</div>
              {summary.bySector.map((row) => (
                <div className="ses-bar-row" key={row.sector}>
                  <div className="ses-bar-label">{row.sector}</div>
                  <div className="ses-bar-track">
                    <div className="ses-stack" style={{ width: `${(row.total / maxSector) * 100}%` }}>
                      {STACK_TIERS.filter((tier) => row[tier] > 0).map((tier) => (
                        <Tooltip key={tier} title={`${t(tierLabelKey(tier))}: ${row[tier]}`}>
                          <div
                            className="ses-stack-segment"
                            style={{
                              flexGrow: row[tier],
                              backgroundColor: SES_SIGNIFICANCE_COLORS[tier],
                            }}
                          />
                        </Tooltip>
                      ))}
                    </div>
                  </div>
                  <div className="ses-bar-count">{row.total}</div>
                </div>
              ))}
              <div className="ses-legend">
                {STACK_TIERS.map((tier) => (
                  <span className="ses-legend-item" key={tier}>
                    <span
                      className="ses-legend-swatch"
                      style={{ backgroundColor: SES_SIGNIFICANCE_COLORS[tier] }}
                    />
                    {t(tierLabelKey(tier))}
                  </span>
                ))}
              </div>
            </div>
          </Col>
        </Row>
      </div>
    </div>
  );
};
