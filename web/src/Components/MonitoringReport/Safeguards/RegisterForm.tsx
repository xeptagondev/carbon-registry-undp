import { Button, Col, Empty, Form, FormInstance, Input, Row, Select } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { TFunction } from 'i18next';

import { OVERALL_RISK_CATEGORY_OPTIONS } from '../../../Definitions/Enums/overallRiskCategory';
import { SesRiskCategorySource } from '../../../Definitions/Enums/projectSafeguards';
import { SafeguardsFormMode, SafeguardsProfile } from './interface';
import { isReadOnly, requiredWhenEditing } from './helper';
import RiskCard from './RiskCard';
import './safeguards.scss';

interface SafeguardsRegisterFormProps {
  t: TFunction<string[], undefined, string[]>;
  form: FormInstance;
  // Create/edit while the developer is filling the period in, or view once it is filed.
  mode: SafeguardsFormMode;
  // The monitoring report under review carried no register - see below.
  notApplicable?: boolean;
  profile?: SafeguardsProfile;
  // Where the category and screening document were carried over from: the Validation Report
  // when the certifier recorded one, else the PDD. Absent (or Developer) when neither screened
  // the project, so the category is the developer's to choose.
  carriedCategorySource?: SesRiskCategorySource;
  // "V1.1" on a saved record, or the label this submission will take.
  versionLabel?: string;
  // Forces a re-read of the form's values, so the cards can react to a changed picker.
  onValuesChanged: () => void;
  formValues: any;
}

// The safeguards register, rendered identically by the Monitoring Report (where it is filled in)
// and the Verification Report (where it is reviewed). Built once, because a second copy would
// drift and a certifier would stop seeing exactly what the developer entered.
//
// The notApplicable case is the one that matters operationally. Neither report's stepper passes
// onChange to its <Steps>, so navigation is strictly next/prev - a step a user cannot satisfy is
// a report they can never submit. Every monitoring report filed before this feature has no
// register, and a certifier opening one would otherwise be stranded short of the submit button.
// It renders the same register as every other state, read-only and empty: the sector the project
// is registered under, an unset category and screening document, and "No Risks Recorded" where
// the cards would be. Showing the real shape of the register beats a notice in its place - the
// certifier sees what was and was not collected, in the layout they already know. Nothing here
// is required and no field validates, so NEXT stays live.
// The screening document is shown by name, the way the PDD's own screening records it, rather
// than as an upload control: nothing on this step files a new one. Form.Item injects the stored
// value, so the field keeps the file objects the payload needs while the control renders only
// their names.
const ScreeningDocumentNames = (props: { value?: any; placeholder?: string }) => {
  const { value, placeholder } = props;
  const names = (Array.isArray(value) ? value : value ? [value] : [])
    .map((file: any) =>
      typeof file === 'string' ? file.split('/').pop() : file?.name ?? file?.url?.split('/').pop()
    )
    .filter(Boolean);

  return <Input disabled value={names.join(', ')} placeholder={placeholder} />;
};

const SafeguardsRegisterForm = (props: SafeguardsRegisterFormProps) => {
  const {
    t,
    mode,
    notApplicable,
    profile,
    carriedCategorySource,
    onValuesChanged,
    formValues,
  } = props;

  // A legacy report has no register to show, but it still has a project behind it: the sector
  // renders, the rest stays blank rather than being hidden.
  const readOnly = isReadOnly(mode, notApplicable);
  // The category is the developer's to choose unless a screening actually came through.
  // Defaulting to editable fails toward capturing the data rather than toward a read-only empty
  // field nobody can complete - the same call the Validation Report's step makes.
  const carried =
    carriedCategorySource === SesRiskCategorySource.VALIDATION ||
    carriedCategorySource === SesRiskCategorySource.PDD;
  const carriedHint =
    carriedCategorySource === SesRiskCategorySource.VALIDATION
      ? `${t('safeguardsRegister:carriedFromValidation')}`
      : `${t('safeguardsRegister:carriedFromPdd')}`;
  const risks = formValues?.risks ?? [];

  return (
    <>
      {profile?.profileAvailable && !readOnly && (
        <div className="monitoring-safeguards-profile-hint">
          {`${t('safeguardsRegister:profileLoaded', {
            version: profile.templateVersionNumber,
            risks: profile.risks.length,
            measures: profile.measures.length,
            indicators: profile.indicators.length,
          })}`}
        </div>
      )}

      <Row className="row" gutter={[40, 16]}>
        <Col xl={8} md={24}>
          {/* Read-only always, and taken from the project record at submit: the sector decides
              which library was loaded, so letting it be edited here would let the register
              disagree with the project about what was screened. */}
          <Form.Item label={`${t('safeguardsRegister:sector')}`} name="sector">
            <Input disabled />
          </Form.Item>
        </Col>
        <Col xl={8} md={24}>
          <Form.Item
            label={`${t('safeguardsRegister:overallRiskCategory')}`}
            name="overallRiskCategory"
            {...requiredWhenEditing(
              readOnly,
              `${t('safeguardsRegister:overallRiskCategory')} ${t('isRequired')}`
            )}
            extra={carried && !readOnly ? carriedHint : undefined}
          >
            {/* Disabled when it was carried over - the project's category is not re-decided
                every monitoring period. The Validation Report's category wins, because the
                certifier may have changed the developer's PDD value; the PDD's is the fallback.
                Where neither screened the project there is nothing to carry over, so the
                developer picks. */}
            <Select
              placeholder={`${t('safeguardsRegister:select')}`}
              disabled={readOnly || carried}
              allowClear
            >
              {OVERALL_RISK_CATEGORY_OPTIONS.map((option) => (
                <Select.Option key={option.value} value={option.value}>
                  {t(`safeguardsRegister:${option.labelKey}`)}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
        </Col>
        <Col xl={8} md={24}>
          {/* The document is named here, not uploaded or re-uploaded: it was filed with the
              Validation Report's (or the PDD's) screening and this step only carries it over.
              Optional by requirement, so no asterisk and no rule - a project screened by neither
              has nothing to carry over and must still be able to submit. */}
          <Form.Item
            label={`${t('safeguardsRegister:screeningDocumentOptional')}`}
            name="screeningDocument"
          >
            <ScreeningDocumentNames placeholder={`${t('safeguardsRegister:noScreeningDocument')}`} />
          </Form.Item>
        </Col>
      </Row>

      <Form.List name="risks">
        {(fields, { add, remove }) => (
          <>
            {/* Only where nothing can be added. Filling the register in, the ADD ANOTHER RISK
                button below already says the list is empty and what to do about it; read-only,
                there is no other sign that the period simply has no risks on file. */}
            {fields.length === 0 && readOnly && (
              <Empty
                className="monitoring-safeguards-empty"
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={`${t('safeguardsRegister:noRisksRecorded')}`}
              />
            )}
            {fields.map((field) => (
              <RiskCard
                key={field.key}
                t={t}
                name={field.name}
                mode={mode}
                notApplicable={notApplicable}
                profile={profile}
                riskValue={risks[field.name]}
                onRemove={
                  readOnly
                    ? undefined
                    : () => {
                        remove(field.name);
                        onValuesChanged();
                      }
                }
                onChange={onValuesChanged}
              />
            ))}
            {!readOnly && (
              <Button
                type="dashed"
                onClick={() => {
                  add();
                  onValuesChanged();
                }}
                icon={<PlusOutlined />}
                className="monitoring-safeguards-add-risk-button"
              >
                {t('safeguardsRegister:addAnotherRisk')}
              </Button>
            )}
          </>
        )}
      </Form.List>
    </>
  );
};

export default SafeguardsRegisterForm;
