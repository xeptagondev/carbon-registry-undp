import { Button, Form, Modal, Row } from 'antd';
import { ExclamationCircleOutlined } from '@ant-design/icons';
import { useState } from 'react';

import { CustomStepsProps } from './StepProps';
import SafeguardsRegisterForm from './Safeguards/RegisterForm';
import { SafeguardsFormMode, SafeguardsProfile } from './Safeguards/interface';
import { mapFieldsToPayload } from './Safeguards/helper';
import { SesRiskCategorySource } from '../../Definitions/Enums/projectSafeguards';

interface SafeguardsStepProps extends CustomStepsProps {
  profile?: SafeguardsProfile;
  // Validation or Pdd when the category was carried over; undefined when the developer picks.
  carriedCategorySource?: SesRiskCategorySource;
  versionLabel?: string;
  // Set when this monitoring report predates the safeguards step, so the register renders as a
  // notice rather than as an unsatisfiable form - see SafeguardsRegisterForm.
  notApplicable?: boolean;
}

// Step 06 of the Monitoring Report: the period's safeguards risk register.
//
// The sector, the overall risk category and the screening document are carried over rather than
// re-asked - the category and document from the Validation Report, falling back to the PDD.
// The register itself - risks, the measures managing them, and the indicators and evidence
// behind each reported value - is what this step collects.
//
// Submitting with no risks is allowed, behind a confirmation. A project in a sector whose
// library has not been published yet would otherwise be blocked outright, and a record with
// riskCount 0 is what makes the gap visible on the register rather than invisible.
const SafeguardsStep = (props: SafeguardsStepProps) => {
  const {
    prev,
    next,
    form,
    current,
    t,
    handleValuesUpdate,
    disableFields,
    profile,
    carriedCategorySource,
    versionLabel,
    notApplicable,
  } = props;

  // Form.List children read their siblings' values to decide what to offer - which measures the
  // chosen risk suggests, whether the "Other" text field is needed - and antd does not re-render
  // them on a sibling's change by itself.
  const [formVersion, setFormVersion] = useState(0);
  const onValuesChanged = () => setFormVersion((version) => version + 1);

  // This is the monitoring side of the register: the developer's own account of the period.
  // Its two modes are create/edit and view; the certifier's verdict fields belong to the
  // Verification Report and never render here, whichever mode this is in.
  const mode: SafeguardsFormMode = disableFields ? 'view' : 'edit';

  const onFinish = (values: any) => {
    handleValuesUpdate({
      safeguards: mapFieldsToPayload(values, profile, {
        // Which source the category came from, so the register can tell a carried-over category
        // from one the developer typed because neither the Validation Report nor the PDD
        // screened the project.
        riskCategorySource: carriedCategorySource ?? SesRiskCategorySource.DEVELOPER,
      }),
    });
  };

  // The values waiting on the "no risks recorded" confirmation; null when it is closed.
  const [pendingValues, setPendingValues] = useState<Record<string, unknown> | null>(null);

  const proceed = (values: any) => {
    onFinish(values);
    if (next) next();
  };

  const handleSubmit = async (values: any) => {
    const risks = values?.risks ?? [];
    if (risks.length > 0) {
      proceed(values);
      return;
    }

    setPendingValues(values);
  };

  return (
    <>
      {current === 6 && (
        <div>
          <div className="step-form-container">
            <Form
              labelCol={{ span: 20 }}
              wrapperCol={{ span: 24 }}
              className="step-form"
              layout="vertical"
              requiredMark={true}
              form={form}
              onValuesChange={onValuesChanged}
              onFinish={handleSubmit}
            >
              <SafeguardsRegisterForm
                t={t}
                form={form}
                mode={mode}
                notApplicable={notApplicable}
                profile={profile}
                carriedCategorySource={carriedCategorySource}
                versionLabel={versionLabel}
                onValuesChanged={onValuesChanged}
                // Read fresh on every render so the cards see the current picker values. The
                // counter is what makes that render happen.
                formValues={{ ...form.getFieldsValue(true), __v: formVersion }}
              />

              <Row justify={'end'} className="step-actions-end">
                <Button danger onClick={prev} disabled={false}>
                  {t('monitoringReport:back')}
                </Button>
                {/* A view, or a report with no register to show: nothing to validate, and NEXT
                    must stay open or the user is stranded on a step they cannot satisfy. */}
                {disableFields || notApplicable ? (
                  <Button type="primary" onClick={next}>
                    {t('monitoringReport:next')}
                  </Button>
                ) : (
                  <Button type="primary" size={'large'} htmlType={'submit'}>
                    {t('monitoringReport:next')}
                  </Button>
                )}
              </Row>
            </Form>
          </div>
        </div>
      )}

      {/* The system's own popup layout (icon and title in the header, text and buttons left
          aligned) rather than Modal.confirm, which centres its text and puts the icon off to
          one side - the same reason the template editor's discard dialog avoids it. */}
      <Modal
        open={pendingValues !== null}
        title={
          <div className="popup-header">
            <div className="icon">
              <ExclamationCircleOutlined />
            </div>
            <div>{t('safeguardsRegister:noRisksConfirmTitle')}</div>
          </div>
        }
        className="popup-primary"
        width={Math.min(480, window.innerWidth)}
        centered
        onCancel={() => setPendingValues(null)}
        footer={null}
        destroyOnClose
      >
        <p>{t('safeguardsRegister:noRisksConfirmBody')}</p>
        <div className="dialog-form-left">
          <div className="footer" style={{ marginTop: 24 }}>
            <Button htmlType="button" onClick={() => setPendingValues(null)}>
              {t('safeguardsRegister:goBack')}
            </Button>
            <Button
              className="mg-left-2"
              type="primary"
              onClick={() => {
                const values = pendingValues;
                setPendingValues(null);
                proceed(values);
              }}
            >
              {t('safeguardsRegister:continue')}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
};

export default SafeguardsStep;
