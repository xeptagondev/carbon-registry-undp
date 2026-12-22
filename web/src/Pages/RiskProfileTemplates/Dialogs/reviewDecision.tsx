/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  Descriptions,
  Form,
  Input,
  Modal,
  Radio,
  Select,
  Switch,
  Tabs,
  message,
} from "antd";
import { CheckCircleOutlined, CloseCircleOutlined } from "@ant-design/icons";

import { useConnection } from "../../../Context/ConnectionContext/connectionContext";
import { API_PATHS } from "../../../Config/apiConfig";
import {
  RiskIndicatorType,
  RiskIndicatorUnit,
  RiskProfileItemType,
  SesStandard,
  MEANS_OF_VERIFICATION_SUGGESTIONS,
  SES_STANDARD_LABELS,
} from "../../../Definitions/Enums/riskProfileTemplate";
import {
  RiskProfileOptions,
  RiskProfileReviewEntry,
} from "../Interfaces/riskProfileTemplate.interface";
import IndicatorOrderSelect from "./indicatorOrderSelect";

interface ReviewDecisionDialogProps {
  entry: RiskProfileReviewEntry | null;
  hasOpenDraft: boolean;
  options: RiskProfileOptions | null;
  onCancel: () => void;
  onDecided: () => Promise<void> | void;
}

// Add or reject one submitted entry.
//
// The description is pre-filled with what the developer wrote but is editable: the
// registry rewords a sentence for the library, while the developer's own report keeps what
// they typed. The entry's submittedText is therefore shown read-only alongside it.
const ReviewDecisionDialog = ({
  entry,
  hasOpenDraft,
  options,
  onCancel,
  onDecided,
}: ReviewDecisionDialogProps) => {
  const { t } = useTranslation(["common", "riskProfileTemplate"]);
  const { put } = useConnection();
  const [addForm] = Form.useForm();
  const [rejectForm] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("add");

  useEffect(() => {
    if (!entry) return;
    setTab("add");
    addForm.setFieldsValue({
      // An activity's short label: seeded from the same sentence as the description, since
      // that is all the developer typed, and trimmed by the reviewer before it is added.
      name:
        entry.itemType === RiskProfileItemType.ACTIVITY
          ? entry.submittedText?.slice(0, 200)
          : undefined,
      description: entry.submittedText,
      activityCode:
        entry.linkedToType === RiskProfileItemType.ACTIVITY
          ? entry.linkedToCodes?.[0]
          : undefined,
      unit: entry.submittedUnit,
      target: entry.submittedTarget,
      meansOfVerification: entry.submittedMeansOfVerification,
      // The standards the developer picked for their own risk on the monitoring form - the
      // one structured part of a custom risk, so it is prefilled rather than re-chosen.
      sesStandards:
        entry.itemType === RiskProfileItemType.RISK
          ? entry.submittedSesStandards
          : undefined,
    });
    rejectForm.resetFields();
  }, [entry, addForm, rejectForm]);

  const fail = (error: unknown) => {
    const serverMsg = (error as any)?.message;
    message.error(
      typeof serverMsg === "string" && serverMsg
        ? serverMsg
        : t("riskProfileTemplate:saveFailed")
    );
  };

  const add = async (values: any) => {
    setSaving(true);
    try {
      await put(API_PATHS.RPT_REVIEW_ADD, { entryId: entry?.entryId, ...values });
      message.success(t("riskProfileTemplate:saved"));
      await onDecided();
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  };

  const reject = async (values: any) => {
    setSaving(true);
    try {
      await put(API_PATHS.RPT_REVIEW_REJECT, {
        entryId: entry?.entryId,
        ...values,
      });
      message.success(t("riskProfileTemplate:saved"));
      await onDecided();
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  };

  const required = [{ required: true, message: t("riskProfileTemplate:required") }];
  const isRisk = entry?.itemType === RiskProfileItemType.RISK;
  const isIndicator = entry?.itemType === RiskProfileItemType.INDICATOR;
  const isActivity = entry?.itemType === RiskProfileItemType.ACTIVITY;
  // Labelled for what it holds, as in the add/edit dialog. All four kinds reach this form: a
  // developer who picks "Other" for the project activity raises an activity entry, the same
  // way "Other" on a risk, measure or indicator raises one of those.
  const descriptionLabel = isRisk
    ? "risk"
    : isIndicator
    ? "indicator"
    : isActivity
    ? "activity"
    : "measure";
  // Same reasoning as the add/edit dialog: needsWork is required for a progressive
  // indicator and optional for a pass_fail one.
  const indicatorType = Form.useWatch("type", addForm);

  // The modal colors itself to match whichever tab is active - green/primary while
  // adding, red/danger while rejecting - the same way creditActionModal switches its
  // submit button color by proceedAction rather than fixing one color for the dialog.
  const popupType = tab === "reject" ? "danger" : "primary";

  return (
    <Modal
      open={Boolean(entry)}
      title={
        <div className="popup-header">
          <div className="icon">
            {tab === "reject" ? <CloseCircleOutlined /> : <CheckCircleOutlined />}
          </div>
          <div>
            {t(
              tab === "reject"
                ? "riskProfileTemplate:reviewReject"
                : "riskProfileTemplate:reviewAddToTemplate"
            )}
          </div>
        </div>
      }
      className={`popup-${popupType}`}
      onCancel={onCancel}
      footer={null}
      destroyOnClose
      width={720}
    >
      {entry && (
        <>
          <Descriptions size="small" column={1} style={{ marginBottom: 16 }}>
            <Descriptions.Item label={t("riskProfileTemplate:reviewSubmittedText")}>
              {entry.submittedText}
            </Descriptions.Item>
            <Descriptions.Item label={t("riskProfileTemplate:reviewProject")}>
              {entry.projectName || entry.projectRefId} · {entry.reportType}
              {entry.reportVersion ? ` ${entry.reportVersion}` : ""}
            </Descriptions.Item>
            <Descriptions.Item label={t("riskProfileTemplate:reviewSubmittedBy")}>
              {entry.submittedBy} ·{" "}
              {new Date(Number(entry.submittedTime)).toLocaleString()}
            </Descriptions.Item>
            {entry.pinnedVersionNumber && (
              <Descriptions.Item label={t("riskProfileTemplate:reviewPinnedVersion")}>
                {t("riskProfileTemplate:versionLabel", {
                  number: entry.pinnedVersionNumber,
                })}
              </Descriptions.Item>
            )}
          </Descriptions>

          <Tabs
            activeKey={tab}
            onChange={setTab}
            items={[
              {
                key: "add",
                label: t("riskProfileTemplate:reviewAddToTemplate"),
                children: !hasOpenDraft ? (
                  // The API refuses this with a 409; saying it here saves the reviewer
                  // filling in a form that cannot be submitted.
                  <Alert
                    type="warning"
                    showIcon
                    message={t("riskProfileTemplate:reviewNeedsDraft")}
                  />
                ) : (
                  <Form
                    form={addForm}
                    layout="vertical"
                    onFinish={add}
                    className="dialog-form-left"
                  >
                    {/* Activities alone carry a short name, as in the add/edit dialog:
                        it is what the tab and every activity picker show. */}
                    {isActivity && (
                      <Form.Item
                        name="name"
                        label={t("riskProfileTemplate:activityName")}
                        rules={required}
                      >
                        <Input
                          maxLength={200}
                          placeholder={t(
                            "riskProfileTemplate:namePlaceholderActivity"
                          )}
                        />
                      </Form.Item>
                    )}

                    <Form.Item
                      name="description"
                      label={t(`riskProfileTemplate:${descriptionLabel}`)}
                      rules={required}
                    >
                      {/* Same caps as the editor and the server: 500 for an activity's description, 200
                          for a risk, measure or indicator. */}
                      <Input.TextArea rows={3} maxLength={isActivity ? 500 : 200} showCount />
                    </Form.Item>

                    {isRisk && (
                      <>
                        <Form.Item
                          name="activityCode"
                          label={t("riskProfileTemplate:activity")}
                          rules={required}
                        >
                          <Select
                            showSearch
                            optionFilterProp="label"
                            placeholder={t("riskProfileTemplate:selectActivity")}
                            options={(options?.activities ?? []).map((o) => ({
                              value: o.code,
                              label: `${o.code} · ${o.name}`,
                            }))}
                          />
                        </Form.Item>
                        <Form.Item
                          name="sesStandards"
                          label={t("riskProfileTemplate:sesStandards")}
                          rules={required}
                        >
                          <Select
                            mode="multiple"
                            optionFilterProp="label"
                            placeholder={t("riskProfileTemplate:selectSesStandards")}
                            options={Object.values(SesStandard).map((s) => ({
                              value: s,
                              label: SES_STANDARD_LABELS[s],
                            }))}
                          />
                        </Form.Item>
                        {/* Left empty the risk is still added, just with nothing suggested
                            under it - the same as adding a risk by hand. */}
                        <Form.Item
                          name="measureCodes"
                          label={t("riskProfileTemplate:measures")}
                        >
                          <Select
                            mode="multiple"
                            optionFilterProp="label"
                            placeholder={t("riskProfileTemplate:selectMeasures")}
                            options={(options?.measures ?? []).map((o) => ({
                              value: o.code,
                              label: `${o.code} · ${o.description}`,
                            }))}
                          />
                        </Form.Item>
                        <Form.Item
                          name="indicatorCodes"
                          label={t("riskProfileTemplate:indicators")}
                        >
                          <IndicatorOrderSelect
                            options={options?.indicators ?? []}
                            placeholder={t("riskProfileTemplate:selectIndicators")}
                            reorderHint={t("riskProfileTemplate:indicatorOrderHelp")}
                          />
                        </Form.Item>
                      </>
                    )}

                    {isIndicator && (
                      <>
                        <Form.Item
                          name="unit"
                          label={t("riskProfileTemplate:unit")}
                          rules={required}
                        >
                          <Select
                            placeholder={t("riskProfileTemplate:selectUnit")}
                            options={Object.values(RiskIndicatorUnit).map((u) => ({
                              value: u,
                              label: u,
                            }))}
                          />
                        </Form.Item>
                        <Form.Item name="target" label={t("riskProfileTemplate:target")}>
                          <Input
                            maxLength={500}
                            placeholder={t("riskProfileTemplate:targetPlaceholder")}
                          />
                        </Form.Item>
                        <Form.Item
                          name="meansOfVerification"
                          label={t("riskProfileTemplate:meansOfVerification")}
                        >
                          <Select
                            mode="tags"
                            tokenSeparators={[";"]}
                            placeholder={t(
                              "riskProfileTemplate:meansOfVerificationPlaceholder"
                            )}
                            options={MEANS_OF_VERIFICATION_SUGGESTIONS.map((v) => ({
                              value: v,
                              label: v,
                            }))}
                          />
                        </Form.Item>

                        {/* The queue entry never carries a rubric - a developer's
                            "Other" submission is just a sentence - so the reviewer
                            supplies one here; the service refuses to add without it. */}
                        <Form.Item
                          name="type"
                          label={t("riskProfileTemplate:indicatorType")}
                          rules={required}
                          initialValue={RiskIndicatorType.PASS_FAIL}
                        >
                          <Radio.Group>
                            <Radio value={RiskIndicatorType.PASS_FAIL}>
                              {t("riskProfileTemplate:indicatorTypePassFail")}
                            </Radio>
                            <Radio value={RiskIndicatorType.PROGRESSIVE}>
                              {t("riskProfileTemplate:indicatorTypeProgressive")}
                            </Radio>
                          </Radio.Group>
                        </Form.Item>
                        <Form.Item
                          name={["criteria", "fail"]}
                          label={t("riskProfileTemplate:criteriaFail")}
                          rules={required}
                        >
                          <Input.TextArea
                            rows={2}
                            maxLength={500}
                            showCount
                            placeholder={t("riskProfileTemplate:criteriaFailPlaceholder")}
                          />
                        </Form.Item>
                        {/* Offered for both scoring types, as in the add/edit dialog:
                            required for progressive, optional for pass_fail. */}
                        <Form.Item
                          name={["criteria", "needsWork"]}
                          label={t("riskProfileTemplate:criteriaNeedsWork")}
                          rules={
                            indicatorType === RiskIndicatorType.PROGRESSIVE
                              ? required
                              : undefined
                          }
                        >
                          <Input.TextArea
                            rows={2}
                            maxLength={500}
                            showCount
                            placeholder={t(
                              "riskProfileTemplate:criteriaNeedsWorkPlaceholder"
                            )}
                          />
                        </Form.Item>
                        <Form.Item
                          name={["criteria", "pass"]}
                          label={t("riskProfileTemplate:criteriaPass")}
                          rules={required}
                        >
                          <Input.TextArea
                            rows={2}
                            maxLength={500}
                            showCount
                            placeholder={t("riskProfileTemplate:criteriaPassPlaceholder")}
                          />
                        </Form.Item>
                        <Form.Item
                          name="sexDisaggregated"
                          label={t("riskProfileTemplate:sexDisaggregated")}
                          valuePropName="checked"
                          initialValue={false}
                          className="inline-switch-item"
                        >
                          <Switch />
                        </Form.Item>
                        <Form.Item
                          name="dataSourceHint"
                          label={t("riskProfileTemplate:dataSourceHint")}
                        >
                          <Input.TextArea
                            rows={2}
                            maxLength={1000}
                            showCount
                            placeholder={t(
                              "riskProfileTemplate:dataSourceHintPlaceholder"
                            )}
                          />
                        </Form.Item>
                      </>
                    )}

                    <Form.Item
                      name="reviewNote"
                      label={t("riskProfileTemplate:reviewNote")}
                    >
                      <Input.TextArea
                        rows={2}
                        maxLength={2000}
                        placeholder={t("riskProfileTemplate:reviewNotePlaceholder")}
                      />
                    </Form.Item>

                    <Form.Item className="footer">
                      <Button htmlType="button" onClick={onCancel}>
                        {t("riskProfileTemplate:cancel")}
                      </Button>
                      <Button
                        className="mg-left-2"
                        type="primary"
                        htmlType="submit"
                        loading={saving}
                      >
                        {t("riskProfileTemplate:reviewAddToTemplate")}
                      </Button>
                    </Form.Item>
                  </Form>
                ),
              },
              {
                key: "reject",
                label: t("riskProfileTemplate:reviewReject"),
                children: (
                  <Form
                    form={rejectForm}
                    layout="vertical"
                    onFinish={reject}
                    className="dialog-form-left"
                  >
                    <Form.Item
                      name="rejectReason"
                      label={t("riskProfileTemplate:reviewRejectReason")}
                      extra={t("riskProfileTemplate:reviewRejectReasonHelp")}
                      rules={required}
                    >
                      <Input.TextArea
                        rows={3}
                        maxLength={2000}
                        showCount
                        placeholder={t(
                          "riskProfileTemplate:reviewRejectReasonPlaceholder"
                        )}
                      />
                    </Form.Item>
                    <Form.Item
                      name="reviewNote"
                      label={t("riskProfileTemplate:reviewNote")}
                    >
                      <Input.TextArea
                        rows={2}
                        maxLength={2000}
                        placeholder={t("riskProfileTemplate:reviewNotePlaceholder")}
                      />
                    </Form.Item>
                    <Form.Item className="footer">
                      <Button htmlType="button" onClick={onCancel}>
                        {t("riskProfileTemplate:cancel")}
                      </Button>
                      <Button
                        className="mg-left-2"
                        type="primary"
                        htmlType="submit"
                        loading={saving}
                      >
                        {t("riskProfileTemplate:reviewReject")}
                      </Button>
                    </Form.Item>
                  </Form>
                ),
              },
            ]}
          />
        </>
      )}
    </Modal>
  );
};

export default ReviewDecisionDialog;
