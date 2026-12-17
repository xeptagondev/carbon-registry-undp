import { Button, Col, Collapse, Form, Input, Row, Select, Tag } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import TextArea from 'antd/lib/input/TextArea';
import { TFunction } from 'i18next';

import {
  OTHER_OPTION,
  RISK_RATING_OPTIONS,
  RISK_SIGNIFICANCE_OPTIONS,
} from '../../../Definitions/Enums/projectSafeguards';
import { SES_STANDARD_LABELS } from '../../../Definitions/Enums/riskProfileTemplate';
import { SafeguardsFormMode, SafeguardsProfile } from './interface';
import { findProfileRisk, isReadOnly, risksForActivity, suggestSignificance } from './helper';
import MeasureCard from './MeasureCard';
import IndicatorCard from './IndicatorCard';

interface RiskCardProps {
  t: TFunction<string[], undefined, string[]>;
  name: number;
  mode: SafeguardsFormMode;
  notApplicable?: boolean;
  profile?: SafeguardsProfile;
  riskValue: any;
  onRemove?: () => void;
  onChange: () => void;
}

// One risk, as a collapsible card: Section A (the risk and its rating), B (the measures managing
// it) and C (the indicators measuring those measures).
//
// The header carries enough to triage the card while collapsed - the statement, the significance,
// and how many measures and indicators hang off it - because a register with eight risks is
// otherwise eight identical closed rows.
const RiskCard = (props: RiskCardProps) => {
  const { t, name, mode, notApplicable, profile, riskValue, onRemove, onChange } = props;

  const readOnly = isReadOnly(mode, notApplicable);
  const riskOther = riskValue?.riskCode === OTHER_OPTION;
  const profileRisk = findProfileRisk(profile, riskValue?.riskCode);
  const activityCustom = riskValue?.activityCode === OTHER_OPTION;

  // The snapshot wins where there is one: a saved report must keep reading as it was written,
  // even after the registry revises the template's wording.
  const statement = riskValue?.statementSnapshot ?? profileRisk?.description ?? riskValue?.customText;
  const standards: string[] = riskOther
    ? riskValue?.sesStandards ?? []
    : profileRisk?.sesStandards ?? riskValue?.sesStandards ?? [];

  const suggestion = suggestSignificance(riskValue?.impact, riskValue?.probability);
  const measures = riskValue?.measures ?? [];
  const indicators = riskValue?.indicators ?? [];

  const header = (
    <div className="monitoring-safeguards-risk-header">
      <span className="monitoring-safeguards-risk-number">{`${t('safeguardsRegister:risk')} ${
        name + 1
      }`}</span>
      <span className="monitoring-safeguards-risk-statement">
        {statement || t('safeguardsRegister:untitledRisk')}
      </span>
      {riskValue?.significance ? (
        <Tag className="monitoring-safeguards-risk-significance">
          {t(
            `safeguardsRegister:significance.${String(riskValue.significance).toLowerCase()}`
          )}
        </Tag>
      ) : (
        <Tag className="monitoring-safeguards-risk-significance">
          {t('safeguardsRegister:notRated')}
        </Tag>
      )}
      <span className="monitoring-safeguards-risk-counts">
        {`${measures.length} ${t('safeguardsRegister:measuresLabel')} · ${
          indicators.length
        } ${t('safeguardsRegister:indicatorsLabel')}`}
      </span>
    </div>
  );

  // antd 4 here, so this is Collapse.Panel rather than the items prop of antd 5.
  //
  // Every panel is open in review mode, and all of them render even while collapsed. Both are
  // needed for the certifier's rating to be genuinely required: antd 4 does not mount a panel's
  // children until it is first opened, so the Form.Items inside a never-opened risk are never
  // registered and validateFields skips them - a certifier could rate risk 1, leave the rest
  // shut, and NEXT would pass with exactly the unrated indicators the rule exists to catch.
  // forceRender closes that hole; opening the panels is what stops a blocked NEXT from
  // pointing at an error nobody can see.
  return (
    <Collapse
      className="monitoring-safeguards-risk-card"
      defaultActiveKey={readOnly || name === 0 ? ['panel'] : []}
    >
      <Collapse.Panel
        key="panel"
        forceRender
        header={header}
        extra={
          !readOnly && onRemove ? (
            <Button
              type="text"
              danger
              icon={<DeleteOutlined />}
              onClick={(event) => {
                // Without this the click toggles the panel as well as deleting the risk.
                event.stopPropagation();
                onRemove();
              }}
              aria-label={`${t('safeguardsRegister:removeRisk')}`}
            />
          ) : undefined
        }
      >
        <>
              {/* ---- Section A: the risk and its rating ---- */}
              <div className="monitoring-safeguards-section-title">
                {t('safeguardsRegister:sectionActivityAndRisk')}
              </div>

              <Row className="row" gutter={[16, 0]}>
                <Col xl={12} md={24}>
                  <Form.Item
                    label={`${t('safeguardsRegister:projectActivity')}`}
                    name={[name, 'activityCode']}
                  >
                    <Select
                      placeholder={`${t('safeguardsRegister:select')}`}
                      disabled={readOnly}
                      onChange={onChange}
                      allowClear
                    >
                      {(profile?.activities ?? []).map((activity) => (
                        <Select.Option key={activity.code} value={activity.code}>
                          {`${activity.code} - ${activity.name}`}
                        </Select.Option>
                      ))}
                      <Select.Option key={OTHER_OPTION} value={OTHER_OPTION}>
                        {t('safeguardsRegister:other')}
                      </Select.Option>
                    </Select>
                  </Form.Item>

                  {/* An activity the registry has not published yet. The risk under it can only
                      be the developer's own - no library risk is filed against an activity that
                      does not exist - so the risk list beside this one empties to just Other. */}
                </Col>
                <Col xl={12} md={24}>
                  {/* Cascades off the activity: choosing one narrows the risks to those the
                      registry filed under it. With no activity chosen every risk is offered, so
                      the list is never mysteriously empty. */}
                  <Form.Item
                    label={`${t('safeguardsRegister:risk')}`}
                    name={[name, 'riskCode']}
                    required={!readOnly}
                    rules={[
                      {
                        validator: async (rule, value) => {
                          if (readOnly) return;
                          if (!value) {
                            throw new Error(
                              `${t('safeguardsRegister:risk')} ${t('isRequired')}`
                            );
                          }
                        },
                      },
                    ]}
                  >
                    <Select
                      placeholder={`${t('safeguardsRegister:select')}`}
                      disabled={readOnly}
                      onChange={onChange}
                      allowClear
                    >
                      {risksForActivity(profile, riskValue?.activityCode).map((risk) => (
                        <Select.Option key={risk.code} value={risk.code}>
                          {`${risk.code} - ${risk.description}`}
                        </Select.Option>
                      ))}
                      <Select.Option key={OTHER_OPTION} value={OTHER_OPTION}>
                        {t('safeguardsRegister:other')}
                      </Select.Option>
                    </Select>
                  </Form.Item>
                </Col>
              </Row>
              {activityCustom && (
                <Form.Item
                  label={`${t('safeguardsRegister:yourActivity')}`}
                  name={[name, 'customActivityText']}
                  required={!readOnly}
                  rules={[
                    {
                      validator: async (rule, value) => {
                        if (readOnly) return;
                        if (!value || String(value).trim() === '') {
                          throw new Error(
                            `${t('safeguardsRegister:yourActivity')} ${t('isRequired')}`
                          );
                        }
                      },
                    },
                  ]}
                >
                  <Input disabled={readOnly} />
                </Form.Item>
              )}
              {riskOther && (
                <Form.Item
                  label={`${t('safeguardsRegister:yourRisk')}`}
                  name={[name, 'customText']}
                  required={!readOnly}
                  rules={[
                    {
                      validator: async (rule, value) => {
                        if (readOnly) return;
                        if (!value || String(value).trim() === '') {
                          throw new Error(
                            `${t('safeguardsRegister:yourRisk')} ${t('isRequired')}`
                          );
                        }
                      },
                    },
                  ]}
                >
                  <Input disabled={readOnly} />
                </Form.Item>
              )}

              {/* Only for a risk the developer typed. A library risk carries the registry's
                  own classification, which the payload reads straight from the profile rather
                  than from this field - so showing it there is a disabled box restating what
                  the risk already is. A typed risk has no classification yet, so there, and
                  only there, the developer chooses. */}
              {riskOther && (
                <Form.Item
                  label={`${t('safeguardsRegister:sesStandards')}`}
                  name={[name, 'sesStandards']}
                >
                  <Select
                    mode="multiple"
                    placeholder={`${t('safeguardsRegister:select')}`}
                    disabled={readOnly}
                    value={standards}
                  >
                    {Object.entries(SES_STANDARD_LABELS).map(([value, label]) => (
                      <Select.Option key={value} value={value}>
                        {label}
                      </Select.Option>
                    ))}
                  </Select>
                </Form.Item>
              )}

              <Row className="row" gutter={[16, 0]}>
                <Col xl={6} md={12}>
                  <Form.Item
                    label={`${t('safeguardsRegister:impact')}`}
                    name={[name, 'impact']}
                  >
                    <Select disabled={readOnly} onChange={onChange} allowClear>
                      {RISK_RATING_OPTIONS.map((value) => (
                        <Select.Option key={value} value={value}>
                          {value}
                        </Select.Option>
                      ))}
                    </Select>
                  </Form.Item>
                </Col>
                <Col xl={6} md={12}>
                  <Form.Item
                    label={`${t('safeguardsRegister:probability')}`}
                    name={[name, 'probability']}
                  >
                    <Select disabled={readOnly} onChange={onChange} allowClear>
                      {RISK_RATING_OPTIONS.map((value) => (
                        <Select.Option key={value} value={value}>
                          {value}
                        </Select.Option>
                      ))}
                    </Select>
                  </Form.Item>
                </Col>
                <Col xl={12} md={24}>
                  {/* The grid's suggestion is shown as a hint and never written into the field.
                      Screening is a judgement the developer makes and the certifier challenges;
                      a prefilled default would turn it into one nobody revisits, and the register
                      could no longer show where a developer deliberately departed from the grid. */}
                  <Form.Item
                    label={`${t('safeguardsRegister:significanceLabel')}`}
                    name={[name, 'significance']}
                    extra={
                      suggestion && !readOnly
                        ? `${t('safeguardsRegister:matrixSuggests')}: ${t(
                            `safeguardsRegister:significance.${String(
                              suggestion
                            ).toLowerCase()}`
                          )}`
                        : undefined
                    }
                  >
                    <Select
                      placeholder={`${t('safeguardsRegister:select')}`}
                      disabled={readOnly}
                      onChange={onChange}
                      allowClear
                    >
                      {RISK_SIGNIFICANCE_OPTIONS.map((option) => (
                        <Select.Option key={option.value} value={option.value}>
                          {t(`safeguardsRegister:${option.labelKey}`)}
                        </Select.Option>
                      ))}
                    </Select>
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                label={`${t('safeguardsRegister:whyThisRating')}`}
                name={[name, 'rationale']}
              >
                <TextArea rows={3} disabled={readOnly} />
              </Form.Item>

              {/* ---- Section B: management measures ---- */}
              <div className="monitoring-safeguards-section-title">
                {t('safeguardsRegister:sectionManagementMeasures')}
              </div>

              <Form.List name={[name, 'measures']}>
                {(fields, { add, remove }) => (
                  <>
                    {fields.map((field) => (
                      <MeasureCard
                        key={field.key}
                        t={t}
                        name={field.name}
                        mode={mode}
                        notApplicable={notApplicable}
                        profile={profile}
                        riskCode={riskValue?.riskCode}
                        measureValue={measures[field.name]}
                        onRemove={
                          readOnly
                            ? undefined
                            : () => {
                                remove(field.name);
                                onChange();
                              }
                        }
                        onChange={onChange}
                      />
                    ))}
                    {!readOnly && (
                      <Button
                        type="dashed"
                        onClick={() => {
                          add();
                          onChange();
                        }}
                        icon={<PlusOutlined />}
                        className="monitoring-safeguards-add-button"
                      >
                        {t('safeguardsRegister:addMeasure')}
                      </Button>
                    )}
                  </>
                )}
              </Form.List>

              {/* ---- Section C: monitoring indicators ---- */}
              <div className="monitoring-safeguards-section-title">
                {t('safeguardsRegister:sectionIndicators')}
              </div>

              <Form.List name={[name, 'indicators']}>
                {(fields, { add, remove }) => (
                  <>
                    {fields.map((field) => (
                      <IndicatorCard
                        key={field.key}
                        t={t}
                        name={field.name}
                        fieldKey={field.key}
                        mode={mode}
                        notApplicable={notApplicable}
                        profile={profile}
                        riskCode={riskValue?.riskCode}
                        riskName={name}
                        indicatorValue={indicators[field.name]}
                        onRemove={
                          readOnly
                            ? undefined
                            : () => {
                                remove(field.name);
                                onChange();
                              }
                        }
                        onChange={onChange}
                      />
                    ))}
                    {!readOnly && (
                      <Button
                        type="dashed"
                        onClick={() => {
                          add();
                          onChange();
                        }}
                        icon={<PlusOutlined />}
                        className="monitoring-safeguards-add-button"
                      >
                        {t('safeguardsRegister:addIndicator')}
                      </Button>
                    )}
                  </>
                )}
              </Form.List>
        </>
      </Collapse.Panel>
    </Collapse>
  );
};

export default RiskCard;
