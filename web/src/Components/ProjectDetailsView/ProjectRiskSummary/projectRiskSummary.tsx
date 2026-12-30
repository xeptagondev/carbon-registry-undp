/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { safeHref } from '../../../Utils/safeHref';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Card, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/lib/table';
import { SafetyCertificateOutlined } from '@ant-design/icons';

import { useConnection } from '../../../Context/ConnectionContext/connectionContext';
import { useUserContext } from '../../../Context/UserInformationContext/userInformationContext';
import { CompanyRole } from '../../../Definitions/Enums/company.role.enum';
import { API_PATHS } from '../../../Config/apiConfig';
import {
  EVIDENCE_VISIBILITY_OPTIONS,
  MEASURE_TIMING_OPTIONS,
} from '../../../Definitions/Enums/projectSafeguards';
import {
  CATEGORY_TAG_COLOR,
  finalSignificance,
  formatDate,
  hasVerification,
} from '../../../Pages/SafeguardsRegister/helper';
import './projectRiskSummary.scss';

// The project's safeguards register, summarised on the project detail page: one row per risk of
// every live version - the current revision of each monitoring cycle, whether a monitoring or a
// verification report filed it. Superseded revisions are left to the Risk Profile, whose version
// dropdown is the place to read what a cycle used to say.
//
// Shown only to the three roles the register is granted to, and only when the project has a
// register the caller may read. Anyone else gets no card rather than an error: this page is
// shared by every role, and "no safeguards register here" needs no explanation.

const READERS = [
  CompanyRole.DESIGNATED_NATIONAL_AUTHORITY,
  CompanyRole.PROJECT_DEVELOPER,
  CompanyRole.INDEPENDENT_CERTIFIER,
];

type VersionRecord = { version: any; record: any };

type Row = {
  key: string;
  version: any;
  record: any;
  risk?: any;
  // How many rows the Version cell spans: the version's risk count on its first row, 0 after.
  versionSpan: number;
};

const Dash = () => <span className="muted">—</span>;

const BulletList = ({ items }: { items: React.ReactNode[] }) =>
  items.length ? (
    <ul className="cell-list">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ul>
  ) : (
    <Dash />
  );

const ProjectRiskSummary = ({ projectRefId }: { projectRefId?: string }) => {
  const { t } = useTranslation(['safeguardsRegister']);
  const { get } = useConnection();
  const { userInfoState } = useUserContext();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [versions, setVersions] = useState<VersionRecord[]>([]);

  const canRead = READERS.includes(userInfoState?.companyRole as CompanyRole);

  useEffect(() => {
    if (!projectRefId || !canRead) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const response = await get(API_PATHS.SES_REGISTER_VERSIONS(projectRefId));
        // Newest first from the server; only the live revision of each cycle is kept.
        const live = (response?.data ?? []).filter((version: any) => version.isLatest);
        const records = await Promise.all(
          live.map((version: any) =>
            get(API_PATHS.SES_REGISTER_RECORD_BY_ID(version.recordId)).then(
              (recordResponse: any) => ({ version, record: recordResponse?.data })
            )
          )
        );
        if (!cancelled) setVersions(records);
      } catch {
        // A 403 (another company's developer, an unassigned certifier) or a failed read: no
        // card, and no toast on a page that is not about safeguards.
        if (!cancelled) setVersions([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectRefId, canRead]);

  if (!canRead || loading || versions.length === 0) return null;

  const latest = versions[0];
  const category =
    latest.record?.derivedRiskCategory ??
    latest.record?.overallRiskCategory ??
    latest.version?.derivedRiskCategory ??
    latest.version?.overallRiskCategory;

  const timingLabel = (measure: any) => {
    if (measure.customTiming) return measure.customTiming;
    const option = MEASURE_TIMING_OPTIONS.find((entry) => entry.value === measure.timing);
    return option ? t(`safeguardsRegister:${option.labelKey}`) : undefined;
  };

  const visibilityLabel = (evidence: any) => {
    const option = EVIDENCE_VISIBILITY_OPTIONS.find(
      (entry) => entry.value === evidence.visibility
    );
    return option ? t(`safeguardsRegister:${option.labelKey}`) : undefined;
  };

  const rows: Row[] = versions.flatMap(({ version, record }) => {
    const risks: any[] = record?.risks ?? [];
    if (!risks.length) {
      return [{ key: version.recordId, version, record, versionSpan: 1 }];
    }
    return risks.map((risk, index) => ({
      key: `${version.recordId}-${risk.riskId}`,
      version,
      record,
      risk,
      versionSpan: index === 0 ? risks.length : 0,
    }));
  });

  // The empty-version row puts its message across every column after Version.
  const riskCellSpan = (row: Row, firstRiskColumn = false) =>
    row.risk ? {} : { colSpan: firstRiskColumn ? 5 : 0 };

  const columns: ColumnsType<Row> = [
    {
      title: t('safeguardsRegister:columnVersion'),
      key: 'version',
      width: 190,
      onCell: (row) => ({ rowSpan: row.versionSpan }),
      render: (_, { version, record }) => (
        <div className="version-cell">
          <div className="version-label">{version.versionLabel}</div>
          <div className="muted">{formatDate(version.submittedTime)}</div>
          <div className="muted">
            {t(
              `safeguardsRegister:reportType.${
                version.sourceReportType === 'VerificationReport' ? 'verification' : 'monitoring'
              }`
            )}
          </div>
          <div className="version-tags">
            {version.status === 'Returned' && (
              <Tag color="red">{t('safeguardsRegister:statusReturned')}</Tag>
            )}
            {hasVerification(record) ? (
              <Tag color="green">{t('safeguardsRegister:verified')}</Tag>
            ) : (
              // Only a version the certifier sent back was actually suspended. One that simply
              // has no verification yet is still waiting its turn, and says nothing.
              version.status === 'Returned' && (
                <Tag color="default">{t('safeguardsRegister:awaitingVerification')}</Tag>
              )
            )}
          </div>
        </div>
      ),
    },
    {
      title: t('safeguardsRegister:risk'),
      key: 'risk',
      width: 260,
      onCell: (row) => riskCellSpan(row, true),
      render: (_, { risk }) =>
        risk ? (
          risk.statement || <Dash />
        ) : (
          <span className="muted">{t('safeguardsRegister:noRisksRecorded')}</span>
        ),
    },
    {
      title: t('safeguardsRegister:significanceLabel'),
      key: 'significance',
      width: 130,
      onCell: (row) => riskCellSpan(row),
      render: (_, { risk }) => {
        const value = finalSignificance(risk);
        return value
          ? t(`safeguardsRegister:significance.${String(value).toLowerCase()}`)
          : t('safeguardsRegister:notRated');
      },
    },
    {
      title: t('safeguardsRegister:columnMeasures'),
      key: 'measures',
      onCell: (row) => riskCellSpan(row),
      render: (_, { risk }) => (
        <BulletList
          items={(risk?.measures ?? []).map((measure: any) => {
            const detail = [measure.responsibleEntity, timingLabel(measure)].filter(Boolean);
            return `${measure.text}${detail.length ? ` (${detail.join(', ')})` : ''}`;
          })}
        />
      ),
    },
    {
      title: t('safeguardsRegister:columnIndicators'),
      key: 'indicators',
      onCell: (row) => riskCellSpan(row),
      render: (_, { risk }) => (
        <BulletList
          items={(risk?.indicators ?? []).map((indicator: any) => {
            const name = [indicator.profileIndicatorCode, indicator.text]
              .filter(Boolean)
              .join(' ');
            const progress = [
              indicator.valueThisPeriod,
              indicator.target
                ? `${t('safeguardsRegister:target').toLowerCase()} ${indicator.target}`
                : undefined,
            ]
              .filter(Boolean)
              .join(' / ');
            return progress ? `${name}: ${progress}` : name;
          })}
        />
      ),
    },
    {
      title: t('safeguardsRegister:evidence'),
      key: 'evidence',
      width: 240,
      onCell: (row) => riskCellSpan(row),
      render: (_, { risk }) => {
        // Evidence filed against the risk itself, any of its measures or any of its indicators.
        const evidence: any[] = [
          ...(risk?.evidence ?? []),
          ...(risk?.measures ?? []).flatMap((measure: any) => measure.evidence ?? []),
          ...(risk?.indicators ?? []).flatMap((indicator: any) => indicator.evidence ?? []),
        ];
        return (
          <BulletList
            items={evidence.map((item) => {
              const href = item.storageKey || item.externalUrl;
              const name = item.title || href || t('safeguardsRegister:evidence');
              const suffix = [
                item.evidenceDate ? `, ${formatDate(item.evidenceDate)}` : '',
                visibilityLabel(item) ? ` (${visibilityLabel(item)})` : '',
              ].join('');
              return (
                <span key={item.evidenceId}>
                  {href ? (
                    <a href={safeHref(href)} target="_blank" rel="noopener noreferrer">
                      {name}
                    </a>
                  ) : (
                    name
                  )}
                  {suffix}
                </span>
              );
            })}
          />
        );
      },
    },
  ];

  return (
    <Card className="card-container project-risk-summary">
      <div className="risk-summary-header">
        <div className="risk-summary-title">
          <SafetyCertificateOutlined className="risk-summary-icon" />
          <span>{t('safeguardsRegister:projectRiskRegistry')}</span>
        </div>
        <div className="risk-summary-meta">
          <span className="muted">{t('safeguardsRegister:overallRiskCategory')}</span>
          {category ? (
            <Tag color={CATEGORY_TAG_COLOR[category]}>
              {t(`safeguardsRegister:riskCategory.${String(category).toLowerCase()}`)}
            </Tag>
          ) : (
            <span>{t('safeguardsRegister:notRated')}</span>
          )}
          <span className="muted">
            {`· ${t('safeguardsRegister:latestVersion')} ${latest.version.versionLabel}` +
              (latest.version.submittedTime
                ? ` · ${formatDate(latest.version.submittedTime)}`
                : '')}
          </span>
          <Button
            onClick={() =>
              navigate(`/safeguards/riskRegister/${encodeURIComponent(projectRefId as string)}`)
            }
          >
            {t('safeguardsRegister:viewRiskProfile')}
          </Button>
        </div>
      </div>
      <Table
        className="risk-summary-table"
        columns={columns}
        dataSource={rows}
        pagination={false}
        bordered={false}
        scroll={{ x: 1100 }}
      />
    </Card>
  );
};

export default ProjectRiskSummary;
