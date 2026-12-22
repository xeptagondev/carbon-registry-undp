import { Alert, Button, Col, Form, Row, Select, Upload } from "antd";
import { UploadOutlined } from "@ant-design/icons";
import TextArea from "antd/lib/input/TextArea";
import { ValidationStepsProps } from "./StepProps";
import { OVERALL_RISK_CATEGORY_OPTIONS } from "../../Definitions/Enums/overallRiskCategory";
import { fileUploadValueExtract } from "../../Utils/utilityHelper";

// Step 06 of the Validation Report: the independent certifier confirms the project's social and
// environmental risk category.
//
// Normally the summary and the screening document are the PDD's, shown read-only - the stepper
// prefills them from the PDD it already fetches - and only the category and the remarks are the
// validator's. The category is kept separate from the PDD's on purpose: they are allowed to
// differ.
//
// PDDs submitted before the safeguards section existed carry no screening. There, read-only
// empty fields would leave the validator no way to record one, so pddScreeningAvailable is
// false and the summary and the upload become theirs to fill. Either way this report ends up
// holding a complete screening record of its own.
const SafeguardsScreening = (props: ValidationStepsProps) => {
  const {
    prev,
    next,
    form,
    current,
    t,
    handleValuesUpdate,
    disableFields,
    pddScreeningAvailable,
  } = props;

  // The PDD's values are the validator's to edit unless a screening actually came through.
  // Defaulting to editable fails toward capturing the data rather than toward a form that
  // shows empty read-only fields and cannot be completed.
  const fromPdd = pddScreeningAvailable === true;
  const summaryDisabled = fromPdd || disableFields;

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
      screeningDocument: await fileUploadValueExtract(
        values,
        "screeningDocument"
      ),
      screeningSummary: values?.screeningSummary,
      remarks: values?.remarks,
    };

    handleValuesUpdate({ safeguardsScreening: tempValues });
  };

  return (
    <>
      {current === 7 && (
        <div>
          <div className="val-report-step-form-container">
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
              {!fromPdd && !disableFields && (
                <Alert
                  type="info"
                  showIcon
                  className="safeguards-no-pdd-screening"
                  message={`${t("validationReport:noPddScreeningNotice")}`}
                />
              )}

              <Row className="row" gutter={[40, 16]}>
                <Col xl={12} md={24}>
                  <Form.Item
                    label={`${t("validationReport:overallRiskCategory")}`}
                    name="overallRiskCategory"
                    rules={[
                      {
                        required: true,
                        message: ``,
                      },
                      {
                        validator: async (rule, value) => {
                          if (
                            value === null ||
                            value === undefined ||
                            value === ""
                          ) {
                            throw new Error(
                              `${t(
                                "validationReport:overallRiskCategory"
                              )} ${t("isRequired")}`
                            );
                          }
                        },
                      },
                    ]}
                  >
                    <Select
                      placeholder={`${t("validationReport:select")}`}
                      disabled={disableFields}
                      allowClear
                    >
                      {OVERALL_RISK_CATEGORY_OPTIONS.map((option) => (
                        <Select.Option key={option.value} value={option.value}>
                          {t(`validationReport:${option.labelKey}`)}
                        </Select.Option>
                      ))}
                    </Select>
                  </Form.Item>
                </Col>
                <Col xl={12} md={24}>
                  <Form.Item
                    label={`${t("validationReport:screeningDocument")}`}
                    name="screeningDocument"
                    valuePropName="fileList"
                    // Asterisk only. The blocking `required` rule is deliberately absent: it
                    // runs independently of the validator below, so a read-only field the PDD
                    // left empty would fail it with an empty message and stop NEXT with nothing
                    // on screen to explain why. The validator owns the condition instead.
                    required
                    getValueFromEvent={normFile}
                    rules={[
                      {
                        validator: async (rule, file) => {
                          // Read-only from the PDD, or a disabled view: nothing to check.
                          if (fromPdd || disableFields) return;
                          if (
                            file === null ||
                            file === undefined ||
                            file.length === 0
                          ) {
                            throw new Error(
                              `${t("validationReport:screeningDocument")} ${t(
                                "isRequired"
                              )}`
                            );
                          }
                          for (let i = 0; i < file?.length; i++) {
                            if (file[i]?.size > maximumImageSize) {
                              throw new Error(`${t("common:maxSizeVal")}`);
                            }
                          }
                        },
                      },
                    ]}
                  >
                    <Upload
                      accept=".doc, .docx, .pdf"
                      beforeUpload={() => false}
                      className="design-upload-section"
                      listType="picture"
                      multiple={false}
                      maxCount={1}
                      // No `disabled` here: antd passes it to the list's action buttons too, which
                      // blocks the download icon. The upload trigger below is already hidden when
                      // the file is locked, and the remove icon is switched off in showUploadList.
                      showUploadList={{
                        showRemoveIcon: !fromPdd && !disableFields,
                        showDownloadIcon: true,
                      }}
                    >
                      {!fromPdd && !disableFields && (
                        <Button
                          className="upload-doc"
                          size="large"
                          icon={<UploadOutlined />}
                        >
                          {t("validationReport:upload")}
                        </Button>
                      )}
                    </Upload>
                  </Form.Item>
                </Col>
              </Row>

              <Form.Item
                className="full-width-form-item"
                label={`${t("validationReport:screeningSummary")}`}
                name="screeningSummary"
                // Asterisk only - see the screeningDocument note above.
                required
                rules={[
                  {
                    validator: async (rule, value) => {
                      // Read-only from the PDD, or a disabled view: nothing to check.
                      if (summaryDisabled) return;
                      if (
                        String(value).trim() === "" ||
                        String(value).trim() === undefined ||
                        value === null ||
                        value === undefined
                      ) {
                        throw new Error(
                          `${t("validationReport:screeningSummary")} ${t(
                            "isRequired"
                          )}`
                        );
                      }
                    },
                  },
                ]}
              >
                <TextArea rows={4} disabled={summaryDisabled} />
              </Form.Item>

              <Form.Item
                className="full-width-form-item"
                label={`${t("validationReport:remarksOptional")}`}
                name="remarks"
              >
                <TextArea rows={4} disabled={disableFields} />
              </Form.Item>

              <Row justify={"end"} className="step-actions-end">
                <Button danger size={"large"} onClick={prev}>
                  {t("validationReport:prev")}
                </Button>
                {disableFields ? (
                  <Button type="primary" onClick={next}>
                    {t("validationReport:next")}
                  </Button>
                ) : (
                  <Button type="primary" size={"large"} htmlType={"submit"}>
                    {t("validationReport:next")}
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
