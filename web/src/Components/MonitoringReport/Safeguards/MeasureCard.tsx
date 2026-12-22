import { Button, Col, Form, Input, Row, Select } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { TFunction } from 'i18next';

import {
  MEASURE_RESPONSIBLE_OPTIONS,
  MEASURE_STATUS_OPTIONS,
  MEASURE_TIMING_OPTIONS,
  MeasureTiming,
  OTHER_OPTION,
} from '../../../Definitions/Enums/projectSafeguards';
import { SafeguardsFormMode, SafeguardsProfile } from './interface';
import {
  clearDependents,
  isReadOnly,
  measuresForRisk,
  OTHER_ITEM_MAX_LENGTH,
  requiredWhenEditing,
} from './helper';

interface MeasureCardProps {
  t: TFunction<string[], undefined, string[]>;
  name: number;
  mode: SafeguardsFormMode;
  notApplicable?: boolean;
  profile?: SafeguardsProfile;
  riskCode?: string;
  // The parent risk's index in the risks Form.List, for absolute field paths.
  riskName: number;
  measureValue: any;
  onRemove?: () => void;
  onChange: () => void;
}

// Section B of a risk card: one management measure addressing the risk.
//
// Choosing "Other" opens a free-text field and says plainly that what is typed there goes to the
// registry's review queue. That notice is not decoration: the developer's words are shown to a
// third party and may end up in the sector library under a reworded form, and they should know
// that before they write.
const MeasureCard = (props: MeasureCardProps) => {
  const {
    t,
    name,
    mode,
    notApplicable,
    profile,
    riskCode,
    riskName,
    measureValue,
    onRemove,
    onChange,
  } = props;

  const form = Form.useFormInstance();
  const readOnly = isReadOnly(mode, notApplicable);
  // A dropdown change clears the fields that only made sense for the previous choice.
  const base = ['risks', riskName, 'measures', name];
  const changeClearing = (fields: string[]) => () => {
    clearDependents(form, base, fields);
    onChange();
  };
  // Mandatory while the register is being filled in; never on a read-only or legacy report.
  const req = (labelKey: string) =>
    requiredWhenEditing(readOnly, `${t(labelKey)} ${t('isRequired')}`);
  const measureOther = measureValue?.measureCode === OTHER_OPTION;
  // MEASURE_RESPONSIBLE_OPTIONS' own Other entry is the literal string 'Other', not
  // the OTHER_OPTION sentinel used by the profile pickers - this list has no profile codes to
  // collide with, so plain text was fine.
  const responsibleOther = measureValue?.responsibleEntity === 'Other';
  const timingOther = measureValue?.timing === MeasureTiming.OTHER;
  const suggested = measuresForRisk(profile, riskCode);

  return (
    <div className="monitoring-safeguards-measure-card">
      <Row className="row" gutter={[16, 0]} align="middle">
        <Col span={23}>
          <Form.Item
            label={`${t('safeguardsRegister:measure')}`}
            name={[name, 'measureCode']}
            required={!readOnly}
            rules={[
              {
                validator: async (rule, value) => {
                  if (readOnly) return;
                  if (!value) {
                    throw new Error(
                      `${t('safeguardsRegister:measure')} ${t('isRequired')}`
                    );
                  }
                },
              },
            ]}
          >
            <Select
              placeholder={`${t('safeguardsRegister:select')}`}
              disabled={readOnly}
              onChange={changeClearing(['customText','textSnapshot'])}
              allowClear
            >
              {suggested.map((measure) => (
                <Select.Option key={measure.code} value={measure.code}>
                  {`${measure.code} - ${measure.description}`}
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
              aria-label={`${t('safeguardsRegister:removeMeasure')}`}
            />
          )}
        </Col>
      </Row>

      {/* Only once Other is actually chosen. Keyed off the sentinel rather than "no library
          code", which is also true before anything is picked - that showed the free-text box on
          an untouched card. The selector above is required, so one can never name nothing. */}
      {measureOther && (
        <Form.Item
          label={`${t('safeguardsRegister:yourMeasure')}`}
          name={[name, 'customText']}
          required={!readOnly}
          rules={[
            {
              validator: async (rule, value) => {
                if (readOnly) return;
                if (!value || String(value).trim() === '') {
                  throw new Error(
                    `${t('safeguardsRegister:yourMeasure')} ${t('isRequired')}`
                  );
                }
              },
            },
          ]}
        >
          <Input disabled={readOnly} maxLength={OTHER_ITEM_MAX_LENGTH} showCount />
        </Form.Item>
      )}

      <Row className="row" gutter={[16, 0]}>
        <Col xl={8} md={24}>
          {/* A list, not free text: the register groups measures by who carries them, and typed
              variants of the same body ("PMU", "the PMU", "P.M.U.") make that grouping useless.
              The list is the country's own - see MEASURE_RESPONSIBLE_OPTIONS. */}
          <Form.Item
            label={`${t('safeguardsRegister:responsible')}`}
            name={[name, 'responsibleEntity']}
            {...req('safeguardsRegister:responsible')}
          >
            <Select
              placeholder={`${t('safeguardsRegister:select')}`}
              disabled={readOnly}
              onChange={changeClearing(['customResponsibleEntity'])}
              allowClear
            >
              {MEASURE_RESPONSIBLE_OPTIONS.map((option) => (
                <Select.Option key={option.value} value={option.value}>
                  {t(`safeguardsRegister:${option.labelKey}`)}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          {/* Only once Other is actually chosen - same gating pattern as the measure itself. */}
          {responsibleOther && (
            <Form.Item
              label={`${t('safeguardsRegister:yourResponsibleEntity')}`}
              name={[name, 'customResponsibleEntity']}
              required={!readOnly}
              rules={[
                {
                  validator: async (rule, value) => {
                    if (readOnly) return;
                    if (!value || String(value).trim() === '') {
                      throw new Error(
                        `${t('safeguardsRegister:yourResponsibleEntity')} ${t('isRequired')}`
                      );
                    }
                  },
                },
              ]}
            >
              <Input disabled={readOnly} />
            </Form.Item>
          )}
        </Col>
        <Col xl={8} md={24}>
          {/* Relative to the project's own schedule, not to calendar dates: a developer reports
              "before construction", not a quarter. */}
          <Form.Item
            label={`${t('safeguardsRegister:timing')}`}
            name={[name, 'timing']}
            {...req('safeguardsRegister:timing')}
          >
            <Select
              placeholder={`${t('safeguardsRegister:select')}`}
              disabled={readOnly}
              onChange={changeClearing(['customTiming'])}
              allowClear
            >
              {MEASURE_TIMING_OPTIONS.map((option) => (
                <Select.Option key={option.value} value={option.value}>
                  {t(`safeguardsRegister:${option.labelKey}`)}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          {/* timing is a fixed Postgres enum and cannot itself hold free text - customTiming is
              where the developer's own schedule goes, written only when timing is Other. */}
          {timingOther && (
            <Form.Item
              label={`${t('safeguardsRegister:yourTiming')}`}
              name={[name, 'customTiming']}
              required={!readOnly}
              rules={[
                {
                  validator: async (rule, value) => {
                    if (readOnly) return;
                    if (!value || String(value).trim() === '') {
                      throw new Error(
                        `${t('safeguardsRegister:yourTiming')} ${t('isRequired')}`
                      );
                    }
                  },
                },
              ]}
            >
              <Input disabled={readOnly} />
            </Form.Item>
          )}
        </Col>
        <Col xl={8} md={24}>
          <Form.Item
            label={`${t('safeguardsRegister:measureStatusLabel')}`}
            name={[name, 'status']}
            {...req('safeguardsRegister:measureStatusLabel')}
          >
            <Select
              placeholder={`${t('safeguardsRegister:select')}`}
              disabled={readOnly}
              onChange={onChange}
              allowClear
            >
              {MEASURE_STATUS_OPTIONS.map((option) => (
                <Select.Option key={option.value} value={option.value}>
                  {t(`safeguardsRegister:${option.labelKey}`)}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
        </Col>
      </Row>
    </div>
  );
};

export default MeasureCard;
