import { Button, Form, Row } from 'antd';

import { VerificationStepProps } from './StepProps';
import SafeguardsRegisterForm from './Safeguards/RegisterForm';
import {
  SafeguardsFormMode,
  SafeguardsProfile,
} from './Safeguards/interface';
import { mapVerificationToPayload } from './Safeguards/helper';
import { useState } from 'react';

interface SafeguardsStepProps extends VerificationStepProps {
  profile?: SafeguardsProfile;
  versionLabel?: string;
  // True when the monitoring report under verification carried no register - every report filed
  // before this feature, plus any already awaiting verification on the day it ships.
  notApplicable?: boolean;
}

// Step 09 of the Verification Report: the developer's safeguards register, read-only, with the
// certifier's verdict against each indicator's criteria bands and one overall Remarks note.
//
// Every developer field is disabled: the certifier reviews what was submitted rather than
// editing it, and the register the dashboard charts has to stay the developer's own account of
// the period. The only things this step writes are the ratings and the remarks, and they are
// stored against the monitoring record rather than on it - a re-submitted verification report
// adds a second set and keeps the first.
//
// notApplicable is not an edge case to tidy up later. Neither stepper passes onChange to its
// <Steps>, so a step the certifier cannot satisfy is a verification report they can never
// submit at all.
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
    versionLabel,
    notApplicable,
  } = props;

  const [formVersion, setFormVersion] = useState(0);
  const onValuesChanged = () => setFormVersion((version) => version + 1);

  // This is the verification side of the same register: the developer's entries read-only
  // throughout, with the certifier's verdicts alongside them. Its two modes are create/edit -
  // the certifier recording those verdicts - and view, a submitted verification read back with
  // the verdicts shown as filed rather than hidden.
  const mode: SafeguardsFormMode = disableFields ? 'view' : 'edit';

  const onFinish = (values: any) => {
    handleValuesUpdate({ safeguards: mapVerificationToPayload(values) });
  };

  return (
    <>
      {current === 10 && (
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
              onFinish={(values: any) => {
                onFinish(values);
                if (next) next();
              }}
            >
              <SafeguardsRegisterForm
                t={t}
                form={form}
                mode={mode}
                notApplicable={notApplicable}
                profile={profile}
                // The register is read-only here either way, so the PDD carry-over question does
                // not arise: nothing on this step is the certifier's to fill except the verdicts.
                pddScreeningAvailable
                versionLabel={versionLabel}
                onValuesChanged={onValuesChanged}
                formValues={{ ...form.getFieldsValue(true), __v: formVersion }}
              />

              <Row justify={'end'} className="step-actions-end">
                <Button danger onClick={prev} disabled={false}>
                  {t('verificationReport:back')}
                </Button>
                {disableFields || notApplicable ? (
                  <Button type="primary" onClick={next}>
                    {t('verificationReport:next')}
                  </Button>
                ) : (
                  <Button type="primary" size={'large'} htmlType={'submit'}>
                    {t('verificationReport:next')}
                  </Button>
                )}
              </Row>
            </Form>
          </div>
        </div>
      )}
    </>
  );
};

export default SafeguardsStep;
