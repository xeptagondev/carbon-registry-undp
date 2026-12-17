import { Button, Col, DatePicker, Form, Input, Row, Select, Tag } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import TextArea from 'antd/lib/input/TextArea';
import { TFunction } from 'i18next';

import {
  ASSESSMENT_RATING_OPTIONS,
  EVIDENCE_PRODUCER_OPTIONS,
  EVIDENCE_VISIBILITY_OPTIONS,
  OTHER_OPTION,
} from '../../../Definitions/Enums/projectSafeguards';
import { RiskIndicatorUnit } from '../../../Definitions/Enums/riskProfileTemplate';
import { SafeguardsFormMode, SafeguardsProfile } from './interface';
import {
  findProfileIndicator,
  indicatorsForRisk,
  otherIndicatorsForSector,
  isVerifierEditable,
  showVerifierFields as canShowVerdicts,
} from './helper';

interface IndicatorCardProps {
  t: TFunction<string[], undefined, string[]>;
  name: number;
  fieldKey: number;
  mode: SafeguardsFormMode;
  notApplicable?: boolean;
  profile?: SafeguardsProfile;
  // The risk this indicator sits under, so the picker can put the indicators the registry
  // suggested for it ahead of the rest of the sector's library.
  riskCode?: string;
  // This indicator's risk's own index in the top-level risks Form.List - needed to address the
  // Target field by its absolute path (form.setFieldValue has no concept of "relative to here").
  riskName: number;
  indicatorValue: any;
  onRemove?: () => void;
  onChange: () => void;
}

// Section C of a risk card: one monitoring indicator and the value reported against it.
//
// The unit is disabled for a profile indicator rather than hidden, because it is what makes the
// reported value legible - "22%" and "22 households" are different answers - and the developer
// needs to see which one they are answering in. It is not sent from here either: the submit step
// reads it out of the profile, since a disabled Select does not reliably round-trip its value.
// For a typed indicator there is no profile entry to supply it, so it becomes a real field there.
//
// In review mode the certifier's Pass / Needs further work / Fail control appears beside the
// criteria bands, which is the only place the three bands and the verdict can be read together.
const IndicatorCard = (props: IndicatorCardProps) => {
  const {
    t,
    name,
    mode,
    notApplicable,
    profile,
    riskCode,
    riskName,
    indicatorValue,
    onRemove,
    onChange,
  } = props;

  const form = Form.useFormInstance();
  // The developer's entries are never the certifier's to change, in either mode.
  const readOnly = true;
  const showVerifierFields = canShowVerdicts(notApplicable);
  const verifierEditable = isVerifierEditable(mode, notApplicable);
  const indicatorOther = indicatorValue?.indicatorCode === OTHER_OPTION;

  // Target tracks whichever indicator is picked - it is the profile's own definition of
  // done, not the developer's to compose, so switching indicators replaces it rather than
  // leaving the previous one's value behind. Never fires for a typed indicator, which has no
  // profile target to offer; Target stays editable there since there is nothing to defer to.
  const handleIndicatorChange = (value: string) => {
    if (value !== OTHER_OPTION) {
      const selectedTarget = findProfileIndicator(profile, value)?.target;
      const targetPath = ['risks', riskName, 'indicators', name, 'target'];
      form.setFieldValue(targetPath, selectedTarget ?? undefined);
    }
    onChange();
  };

  const suggested = indicatorsForRisk(profile, riskCode);
  // The rest of the sector's library, offered below the ones suggested for this risk - a
  // developer picks from what the registry already has before typing their own.
  const otherFromSector = otherIndicatorsForSector(profile, riskCode);
  const profileIndicator = findProfileIndicator(profile, indicatorValue?.indicatorCode);
  // Read back from the saved record when the profile no longer carries the item - an archived
  // indicator still has to render on a report that referenced it.
  const criteria = indicatorValue?.criteria ?? profileIndicator?.criteria;
  const unit = indicatorValue?.unit ?? profileIndicator?.unit;
  // The registry's own evidence-type list for this indicator, in the order it set - the first
  // entry is the one meant to be pre-selected. Empty for a typed indicator, which has no profile
  // entry to supply one, and for a profile indicator the registry never gave a list to.
  const meansOfVerificationOptions = profileIndicator?.meansOfVerification ?? [];

  return (
    <div className="verification-safeguards-indicator-card">
      <Row className="row" gutter={[16, 0]} align="middle">
        <Col span={23}>
          <Form.Item
            label={`${t('safeguardsRegister:indicator')}`}
            name={[name, 'indicatorCode']}
            required={!readOnly}
            rules={[
              {
                validator: async (rule, value) => {
                  if (readOnly) return;
                  if (!value) {
                    throw new Error(
                      `${t('safeguardsRegister:indicator')} ${t('isRequired')}`
                    );
                  }
                },
              },
            ]}
          >
            <Select
              placeholder={`${t('safeguardsRegister:select')}`}
              disabled={readOnly}
              onChange={handleIndicatorChange}
              allowClear
            >
              {suggested.map((indicator) => (
                <Select.Option key={indicator.code} value={indicator.code}>
                  {`${indicator.code} - ${indicator.description} (${t(
                    'safeguardsRegister:suggested'
                  )})`}
                </Select.Option>
              ))}
              {otherFromSector.map((indicator) => (
                <Select.Option key={indicator.code} value={indicator.code}>
                  {`${indicator.code} - ${indicator.description}`}
                </Select.Option>
              ))}
              <Select.Option key={OTHER_OPTION} value={OTHER_OPTION}>
                {t('safeguardsRegister:other')}
              </Select.Option>
            </Select>
          </Form.Item>
        </Col>
        <Col span={1}>
          {!readOnly && onRemove && (
            <Button
              type="text"
              danger
              icon={<DeleteOutlined />}
              onClick={onRemove}
              aria-label={`${t('safeguardsRegister:removeIndicator')}`}
            />
          )}
        </Col>
      </Row>

      {/* Only once Other is actually chosen. Keyed off the sentinel rather than "no library
          code", which is also true before anything is picked - that showed the free-text box on
          an untouched card. The selector above is required, so one can never name nothing. */}
      {indicatorOther && (
        <Form.Item
          label={`${t('safeguardsRegister:yourIndicator')}`}
          name={[name, 'customText']}
          required={!readOnly}
          rules={[
            {
              validator: async (rule, value) => {
                if (readOnly) return;
                if (!value || String(value).trim() === '') {
                  throw new Error(
                    `${t('safeguardsRegister:yourIndicator')} ${t('isRequired')}`
                  );
                }
              },
            },
          ]}
        >
          <Input disabled={readOnly} />
        </Form.Item>
      )}

      <Row className="row" gutter={[16, 0]}>
        <Col xl={8} md={24}>
          {/* Disabled and read from the profile for a library indicator - it is a snapshot,
              not the developer's to set, and a disabled Select does not reliably round-trip
              its value, so submit reads it straight from the profile instead. For a typed
              indicator there is no profile entry to read, so here, and only here, it is a
              real field the developer sets. */}
          {indicatorOther ? (
            <Form.Item label={`${t('safeguardsRegister:unit')}`} name={[name, 'unit']}>
              <Select placeholder={`${t('safeguardsRegister:select')}`} disabled={readOnly} allowClear>
                {Object.values(RiskIndicatorUnit).map((value) => (
                  <Select.Option key={value} value={value}>
                    {value}
                  </Select.Option>
                ))}
              </Select>
            </Form.Item>
          ) : (
            <Form.Item label={`${t('safeguardsRegister:unit')}`}>
              <Input value={unit ?? ''} disabled />
            </Form.Item>
          )}
        </Col>
        <Col xl={8} md={24}>
          <Form.Item label={`${t('safeguardsRegister:target')}`} name={[name, 'target']}>
            <Input disabled={readOnly} />
          </Form.Item>
        </Col>
        <Col xl={8} md={24}>
          <Form.Item
            label={`${t('safeguardsRegister:valueThisPeriod')}`}
            name={[name, 'valueThisPeriod']}
            // Free text, not a number input: real reported values read "22% (164 of 738 farmers
            // geolocated)", and forcing a number would lose the part that makes it verifiable.
            // The chartable number is parsed out of it server-side.
          >
            <Input disabled={readOnly} />
          </Form.Item>
        </Col>
      </Row>

      <Row className="row" gutter={[16, 0]}>
        <Col xl={8} md={24}>
          {/* A list, not free text, when the registry published one for this indicator - the
              same "pick from what the registry already has" pattern as Measure and Indicator
              above. A typed indicator, or a profile one the registry gave no list to, falls back
              to free text since there is nothing to choose from. */}
          <Form.Item
            label={`${t('safeguardsRegister:meansOfVerification')}`}
            name={[name, 'meansOfVerification']}
          >
            {meansOfVerificationOptions.length > 0 ? (
              <Select
                placeholder={`${t('safeguardsRegister:select')}`}
                disabled={readOnly}
                onChange={onChange}
                allowClear
              >
                {meansOfVerificationOptions.map((option) => (
                  <Select.Option key={option} value={option}>
                    {option}
                  </Select.Option>
                ))}
              </Select>
            ) : (
              <Input disabled={readOnly} />
            )}
          </Form.Item>
        </Col>
        <Col xl={8} md={24}>
          {/* A link, not a file: the registry cites where the value came from rather than
              holding a copy of it. */}
          <Form.Item
            label={`${t('safeguardsRegister:evidenceLink')}`}
            name={[name, 'evidenceUrl']}
          >
            <Input disabled={readOnly} placeholder="https://" />
          </Form.Item>
        </Col>
        <Col xl={8} md={24}>
          <Form.Item
            label={`${t('safeguardsRegister:evidenceDate')}`}
            name={[name, 'evidenceDate']}
          >
            <DatePicker disabled={readOnly} style={{ width: '100%' }} />
          </Form.Item>
        </Col>
      </Row>

      <Row className="row" gutter={[16, 0]}>
        <Col xl={12} md={24}>
          <Form.Item label={`${t('safeguardsRegister:producedBy')}`} name={[name, 'producedBy']}>
            <Select
              placeholder={`${t('safeguardsRegister:select')}`}
              disabled={readOnly}
              allowClear
            >
              {EVIDENCE_PRODUCER_OPTIONS.map((option) => (
                <Select.Option key={option.value} value={option.value}>
                  {t(`safeguardsRegister:${option.labelKey}`)}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
        </Col>
        <Col xl={12} md={24}>
          {/* Per document, not per project: grievance records and FPIC minutes routinely name
              individuals, and the developer is who knows which of theirs do. */}
          <Form.Item label={`${t('safeguardsRegister:whoCanSeeIt')}`} name={[name, 'visibility']}>
            <Select
              placeholder={`${t('safeguardsRegister:select')}`}
              disabled={readOnly}
              allowClear
            >
              {EVIDENCE_VISIBILITY_OPTIONS.map((option) => (
                <Select.Option key={option.value} value={option.value}>
                  {t(`safeguardsRegister:${option.labelKey}`)}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
        </Col>
      </Row>

      {criteria && (
        <div className="verification-safeguards-criteria">
          <div className="verification-safeguards-criteria-title">
            {t('safeguardsRegister:criteriaTitle')}
          </div>
          <Row gutter={[16, 8]}>
            <Col xl={8} md={24}>
              <Tag color="error">{t('safeguardsRegister:rating.fail')}</Tag>
              <span className="verification-safeguards-criteria-band">{criteria.fail}</span>
            </Col>
            {criteria.needsWork && (
              <Col xl={8} md={24}>
                <Tag color="warning">{t('safeguardsRegister:rating.needsWork')}</Tag>
                <span className="verification-safeguards-criteria-band">{criteria.needsWork}</span>
              </Col>
            )}
            <Col xl={8} md={24}>
              <Tag color="success">{t('safeguardsRegister:rating.pass')}</Tag>
              <span className="verification-safeguards-criteria-band">{criteria.pass}</span>
            </Col>
          </Row>
        </div>
      )}

      {showVerifierFields && (
        <div className="verification-safeguards-vvb-rating">
          {/* The certifier's verdict, deliberately next to the bands above - rating an indicator
              against criteria you cannot see at the same time is guesswork. Required: every
              indicator the developer reported must carry a verdict, so an unrated one is a gap
              in the review rather than a silent "not assessed".

              Gated on verifierEditable, not on readOnly as the developer's fields in this file
              are: readOnly is true throughout the Verification Report, which is exactly where
              this field lives, so the usual guard would quietly switch the rule off. */}
          <Col xl={8} md={24}>
            <Form.Item
              label={`${t('safeguardsRegister:vvbRating')}`}
              name={[name, 'vvbRating']}
              required={verifierEditable}
              rules={[
                {
                  validator: async (rule, value) => {
                    if (!verifierEditable) return;
                    if (!value) {
                      throw new Error(
                        `${t('safeguardsRegister:vvbRating')} ${t('isRequired')}`
                      );
                    }
                  },
                },
              ]}
            >
              <Select
                placeholder={`${t('safeguardsRegister:select')}`}
                disabled={!verifierEditable}
              >
                {ASSESSMENT_RATING_OPTIONS.map((option) => (
                  <Select.Option key={option.value} value={option.value}>
                    {t(`safeguardsRegister:${option.labelKey}`)}
                  </Select.Option>
                ))}
              </Select>
            </Form.Item>
          </Col>
          <Form.Item
            label={`${t('safeguardsRegister:vvbCommentOptional')}`}
            name={[name, 'vvbComment']}
          >
            <TextArea rows={2} disabled={!verifierEditable} />
          </Form.Item>
        </div>
      )}
    </div>
  );
};

export default IndicatorCard;
