/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Col, Form, Row, Select, Skeleton, Tag, Typography, message } from 'antd';
import { FileTextOutlined, LeftOutlined } from '@ant-design/icons';

import { useConnection } from '../../Context/ConnectionContext/connectionContext';
import { RequireSafeguardsAccess } from '../../Components/Common/AccessControl/RequireDnaAccess';
import { API_PATHS } from '../../Config/apiConfig';
import SafeguardsRegisterForm from '../../Components/VerificationReport/Safeguards/RegisterForm';
import { mapRegisterToFields } from '../../Components/VerificationReport/Safeguards/helper';
import { SafeguardsProfile } from '../../Components/VerificationReport/Safeguards/interface';
import {
  CATEGORY_TAG_COLOR,
  countBySignificance,
  formatDate,
  formatDateTime,
  hasVerification,
} from './helper';
import './safeguardsRegister.scss';

// One project's safeguards register, at any version it has ever filed.
//
// THE BODY IS THE VERIFICATION REPORT'S OWN STEP. Not a lookalike: the same RegisterForm, in
// view mode, fed by the same mapRegisterToFields. A second read-only renderer would drift from
// the one the certifier signs off against, and the whole point of this page is to show what was
// submitted and what was said about it. It also means the certifier's verdicts - per risk, per
// indicator, and the overall remark - come for free, and read back empty on a version that
// never reached verification, which is exactly what a pending review should look like.
//
// The header above it carries what the report step has no place for: which project, which
// version, who filed it and when, and the spread of risks by significance.
const RiskProfileView = () => {
  const { projectRefId } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation(['common', 'safeguardsRegister']);
  const { get } = useConnection();
  const [form] = Form.useForm();

  const [loading, setLoading] = useState(true);
  const [versions, setVersions] = useState<any[]>([]);
  const [selectedRecordId, setSelectedRecordId] = useState<string | undefined>();
  const [record, setRecord] = useState<any>();
  const [profile, setProfile] = useState<SafeguardsProfile | undefined>();
  // Forces the cards to re-read the form after a version swap.
  const [formVersion, setFormVersion] = useState(0);

  const loadRecord = useCallback(
    async (recordId: string) => {
      setLoading(true);
      try {
        const response = await get(API_PATHS.SES_REGISTER_RECORD_BY_ID(recordId));
        const loaded = response?.data;
        setRecord(loaded);

        // resetFields first: a shorter version must not inherit rows from the longer one that
        // was on screen, which Form.List would otherwise keep.
        form.resetFields();
        form.setFieldsValue(mapRegisterToFields(loaded));
        setFormVersion((version) => version + 1);

        if (loaded?.sector) {
          try {
            const profileResponse = await get(API_PATHS.RPT_ACTIVE_PROFILE(loaded.sector));
            setProfile(profileResponse?.data);
          } catch {
            // Non-fatal: every row renders from its own snapshot, and the profile only labels
            // pickers that are disabled here in any case.
            setProfile(undefined);
          }
        }
      } catch (error) {
        const serverMsg = (error as any)?.message;
        message.error(
          typeof serverMsg === 'string' && serverMsg
            ? serverMsg
            : t('safeguardsRegister:loadFailed')
        );
      } finally {
        setLoading(false);
      }
    },
    [get, form, t]
  );

  useEffect(() => {
    const loadVersions = async () => {
      if (!projectRefId) return;
      try {
        const response = await get(API_PATHS.SES_REGISTER_VERSIONS(projectRefId));
        const list = response?.data ?? [];
        setVersions(list);
        if (list.length) {
          setSelectedRecordId(list[0].recordId);
        } else {
          setLoading(false);
        }
      } catch (error) {
        const serverMsg = (error as any)?.message;
        message.error(
          typeof serverMsg === 'string' && serverMsg
            ? serverMsg
            : t('safeguardsRegister:loadFailed')
        );
        setLoading(false);
      }
    };
    loadVersions();
    // Versions are fetched once per project; switching version only refetches the record.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectRefId]);

  useEffect(() => {
    if (selectedRecordId) loadRecord(selectedRecordId);
  }, [selectedRecordId, loadRecord]);

  const selectedVersion = versions.find((version) => version.recordId === selectedRecordId);
  const category = record?.derivedRiskCategory ?? record?.overallRiskCategory;
  const significanceCounts = countBySignificance(record?.risks);
  const verified = hasVerification(record);

  // "V1.1 · 25 Sep 2026 (latest)". The stored label is shown verbatim: V{cycle}.{revision} is
  // what the report stepper shows the developer, and trimming it here would make the two
  // disagree about which version a reader is looking at.
  const versionOptions = versions.map((version) => ({
    value: version.recordId,
    label:
      `${version.versionLabel} · ${formatDate(version.submittedTime)}` +
      (version.isLatest ? ` ${t('safeguardsRegister:latestSuffix')}` : '') +
      (version.status === 'Returned' ? ` · ${t('safeguardsRegister:statusReturned')}` : ''),
  }));

  const metaItem = (label: string, value: React.ReactNode) => (
    <Col xl={6} md={12} sm={24} className="meta-item">
      <div className="meta-label">{label}</div>
      <div className="meta-value">{value}</div>
    </Col>
  );

  return (
    <RequireSafeguardsAccess>
      <div className="safeguards-register-container risk-profile-view">
        <div className="title-bar">
          <Typography.Link onClick={() => navigate('/safeguards/riskRegister')}>
            <LeftOutlined /> {t('safeguardsRegister:riskRegister')}
          </Typography.Link>
          <div className="body-title">{t('safeguardsRegister:riskProfile')}</div>
        </div>

        <div className="content-card header-card">
          <Row justify="space-between" align="middle" gutter={[16, 16]}>
            <Col>
              <div className="project-name">
                {selectedVersion?.projectName ?? record?.projectRefId ?? projectRefId}
              </div>
              {/* What this version is, from the record's own columns. The mockup's ledger
                  reference is deliberately absent: the register lives in the operational
                  database only, and a hash here would be invented. */}
              <div className="project-sub">
                {selectedVersion
                  ? [
                      t('safeguardsRegister:submittedWith', {
                        report: t(
                          `safeguardsRegister:reportType.${
                            selectedVersion.sourceReportType === 'VerificationReport'
                              ? 'verification'
                              : 'monitoring'
                          }`
                        ),
                      }),
                      t('safeguardsRegister:cycleLabel', { cycle: selectedVersion.cycleNumber }),
                      selectedVersion.monitoringPeriodNo
                        ? t('safeguardsRegister:periodLabel', {
                            period: selectedVersion.monitoringPeriodNo,
                          })
                        : undefined,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : null}
              </div>
            </Col>
            <Col>
              <span className="version-label">{t('safeguardsRegister:registerVersion')}</span>
              <Select
                style={{ width: 280 }}
                value={selectedRecordId}
                options={versionOptions}
                onChange={setSelectedRecordId}
                disabled={versions.length === 0}
                placeholder={t('safeguardsRegister:noVersions')}
              />
            </Col>
          </Row>

          <Row gutter={[16, 16]} className="meta-grid">
            {metaItem(t('safeguardsRegister:columnSector'), record?.sector ?? '—')}
            {metaItem(
              t('safeguardsRegister:columnOverallRiskCategory'),
              category ? (
                <Tag color={CATEGORY_TAG_COLOR[category]}>
                  {t(`safeguardsRegister:riskCategory.${String(category).toLowerCase()}`)}
                </Tag>
              ) : (
                <span className="muted">{t('safeguardsRegister:notRated')}</span>
              )
            )}
            {metaItem(t('safeguardsRegister:columnNoOfRisks'), record?.riskCount ?? 0)}
            {metaItem(
              t('safeguardsRegister:screeningDocument'),
              record?.screeningDocument?.storageKey ? (
                <a
                  href={record.screeningDocument.storageKey}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <FileTextOutlined />{' '}
                  {record.screeningDocument.title ??
                    t('safeguardsRegister:screeningDocument')}
                  {record.screeningDate ? ` (${formatDate(record.screeningDate)})` : ''}
                </a>
              ) : (
                <span className="muted">{t('safeguardsRegister:noScreeningDocument')}</span>
              )
            )}
            {metaItem(
              t('safeguardsRegister:submittedBy'),
              record?.submittedBy ?? <span className="muted">—</span>
            )}
            {metaItem(
              t('safeguardsRegister:submittedOn'),
              record?.submittedTime ? (
                formatDateTime(record.submittedTime)
              ) : (
                <span className="muted">—</span>
              )
            )}
            {metaItem(
              t('safeguardsRegister:risksBySignificance'),
              significanceCounts.length ? (
                <span className="significance-counts">
                  {significanceCounts.map((entry) => (
                    <Tag key={entry.value} color={CATEGORY_TAG_COLOR[entry.value]}>
                      {`${t(
                        `safeguardsRegister:significance.${String(entry.value).toLowerCase()}`
                      )} ${entry.count}`}
                    </Tag>
                  ))}
                </span>
              ) : (
                <span className="muted">{t('safeguardsRegister:notRated')}</span>
              )
            )}
            {metaItem(
              t('safeguardsRegister:verificationStatus'),
              verified ? (
                <Tag color="green">{t('safeguardsRegister:verified')}</Tag>
              ) : (
                // Not the same as a certifier finding nothing wrong: nobody has looked yet,
                // and every verdict field below is empty for that reason rather than by
                // anyone's judgement.
                <Tag color="default">{t('safeguardsRegister:awaitingVerification')}</Tag>
              )
            )}
          </Row>
        </div>

        <div className="content-card">
          {loading ? (
            <Skeleton active paragraph={{ rows: 8 }} />
          ) : versions.length === 0 ? (
            <div className="no-register">{t('safeguardsRegister:noRegisterForProject')}</div>
          ) : (
            <Form
              labelCol={{ span: 20 }}
              wrapperCol={{ span: 24 }}
              className="step-form"
              layout="vertical"
              form={form}
            >
              <SafeguardsRegisterForm
                t={t}
                form={form}
                // Always view: this page never writes. The register is written only as part of
                // submitting a Monitoring or Verification Report, which is also why there is no
                // write endpoint behind it.
                mode="view"
                profile={profile}
                pddScreeningAvailable
                versionLabel={record?.versionLabel}
                onValuesChanged={() => undefined}
                formValues={{ ...form.getFieldsValue(true), __v: formVersion }}
              />
            </Form>
          )}
        </div>
      </div>
    </RequireSafeguardsAccess>
  );
};

export default RiskProfileView;
