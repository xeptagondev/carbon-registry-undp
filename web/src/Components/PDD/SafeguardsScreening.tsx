import { Button, Col, Form, Row, Select, Upload } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import TextArea from 'antd/lib/input/TextArea';
import { t } from 'i18next';
import { CustomStepsProps } from './StepProps';
import {
  OVERALL_RISK_CATEGORY_OPTIONS,
} from '../../Definitions/Enums/overallRiskCategory';
import { fileUploadValueExtract } from '../../Utils/utilityHelper';

// Step 06 of the PDD: the project developer's UNDP SESP screening. The category chosen here is
// the developer's own - the Validation Report collects the certifier's confirmed category
// separately, and the two may differ.
const SafeguardsScreening = (props: CustomStepsProps) => {
  const { next, prev, form, current, handleValuesUpdate, disableFields } = props;

  const maximumImageSize = import.meta.env.VITE_APP_MAXIMUM_FILE_SIZE
    ? parseInt(import.meta.env.VITE_APP_MAXIMUM_FILE_SIZE)
    : 5000000;

  const normFile = (e: any) => {
    if (Array.isArray(e)) {
      return e;
    }
    return e?.fileList;
  };

  const onFinish = async (values: any) => {
    const tempValues = {
      overallRiskCategory: values?.overallRiskCategory,
      screeningDocument: await fileUploadValueExtract(values, 'screeningDocument'),
      screeningSummary: values?.screeningSummary,
    };

    handleValuesUpdate({ safeguardsScreening: tempValues });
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
              onFinish={async (values: any) => {
                await onFinish(values);
                if (next) {
                  next();
                }
              }}
            >
              <Row className="row" gutter={[40, 16]}>
                <Col xl={12} md={24}>
                  <Form.Item
                    label={`${t('PDD:overallRiskCategory')}`}
                    name="overallRiskCategory"
                    rules={[
                      {
                        required: true,
                        message: ``,
                      },
                      {
                        validator: async (rule, value) => {
                          if (value === null || value === undefined || value === '') {
                            throw new Error(
                              `${t('PDD:overallRiskCategory')} ${t('isRequired')}`
                            );
                          }
                        },
                      },
                    ]}
                  >
                    <Select
                      placeholder={`${t('PDD:select')}`}
                      disabled={disableFields}
                      allowClear
                    >
                      {OVERALL_RISK_CATEGORY_OPTIONS.map((option) => (
                        <Select.Option key={option.value} value={option.value}>
                          {t(`PDD:${option.labelKey}`)}
                        </Select.Option>
                      ))}
                    </Select>
                  </Form.Item>
                </Col>
                <Col xl={12} md={24}>
                  <Form.Item
                    label={`${t('PDD:screeningDocument')}`}
                    name="screeningDocument"
                    valuePropName="fileList"
                    getValueFromEvent={normFile}
                    rules={[
                      {
                        required: true,
                        message: ``,
                      },
                      {
                        validator: async (rule, file) => {
                          if (disableFields) return;
                          if (file === null || file === undefined || file.length === 0) {
                            throw new Error(
                              `${t('PDD:screeningDocument')} ${t('isRequired')}`
                            );
                          }
                          for (let i = 0; i < file?.length; i++) {
                            if (file[i]?.size > maximumImageSize) {
                              throw new Error(`${t('common:maxSizeVal')}`);
                            }
                          }
                        },
                      },
                    ]}
                  >
                    <Upload
                      accept=".doc, .docx, .pdf"
                      beforeUpload={() => false}
                      className="design-upload-section-pdd"
                      name="design"
                      action="/upload.do"
                      listType="picture"
                      multiple={false}
                      maxCount={1}
                      disabled={disableFields}
                    >
                      {/* View mode only lists the attached file; there is nothing to upload. */}
                      {!disableFields && (
                        <Button className="upload-doc" size="large" icon={<UploadOutlined />}>
                          {t('PDD:upload')}
                        </Button>
                      )}
                    </Upload>
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                className="full-width-form-item"
                label={`${t('PDD:screeningSummary')}`}
                name="screeningSummary"
                rules={[
                  {
                    required: true,
                    message: ``,
                  },
                  {
                    validator: async (rule, value) => {
                      if (
                        String(value).trim() === '' ||
                        String(value).trim() === undefined ||
                        value === null ||
                        value === undefined
                      ) {
                        throw new Error(`${t('PDD:screeningSummary')} ${t('isRequired')}`);
                      }
                    },
                  },
                ]}
              >
                <TextArea rows={4} disabled={disableFields} />
              </Form.Item>

              <Row justify={'end'} className="step-actions-end">
                <Button danger size={'large'} onClick={prev}>
                  {t('PDD:prev')}
                </Button>
                {disableFields ? (
                  <Button type="primary" onClick={next}>
                    {t('PDD:next')}
                  </Button>
                ) : (
                  <Button type="primary" size={'large'} htmlType={'submit'}>
                    {t('PDD:next')}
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

export default SafeguardsScreening;
