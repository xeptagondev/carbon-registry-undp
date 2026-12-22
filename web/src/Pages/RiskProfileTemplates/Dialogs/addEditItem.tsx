/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  Form,
  Input,
  Modal,
  Radio,
  Select,
  Switch,
  message,
} from "antd";
import {
  EditOutlined,
  DashboardOutlined,
  ProjectOutlined,
  ExperimentOutlined,
  WarningOutlined,
} from "@ant-design/icons";

import { useConnection } from "../../../Context/ConnectionContext/connectionContext";
import { API_PATHS } from "../../../Config/apiConfig";
import {
  RiskIndicatorType,
  RiskIndicatorUnit,
  RiskProfileItemKind,
  SesStandard,
  MEANS_OF_VERIFICATION_SUGGESTIONS,
  SES_STANDARD_LABELS,
} from "../../../Definitions/Enums/riskProfileTemplate";
import { RiskProfileOptions } from "../Interfaces/riskProfileTemplate.interface";
import IndicatorOrderSelect from "./indicatorOrderSelect";

interface AddEditItemDialogProps {
  open: boolean;
  kind: RiskProfileItemKind;
  templateId?: string;
  // null means create. The item's version is never sent: the API resolves the target
  // version from the template's open draft, which is what keeps published versions
  // immutable regardless of what a client asks for.
  item: any | null;
  options: RiskProfileOptions | null;
  onCancel: () => void;
  onSaved: () => Promise<void> | void;
}

// Each kind is added under its own icon rather than a shared plus, so the dialog says
// what is being added before its title is read. Editing keeps one pencil for all four:
// there the kind is already established and the action is what differs.
const ADD_ICON: Record<string, JSX.Element> = {
  activity: <ProjectOutlined />,
  risk: <WarningOutlined />,
  measure: <ExperimentOutlined />,
  indicator: <DashboardOutlined />,
};

// The main text field is labelled for what it holds. An activity has a Name above it,
// so its text field stays "Description"; the other three kinds ARE their text, so the
// field is simply "Risk", "Measure" or "Indicator".
const descriptionLabelKey: Record<string, string> = {
  activity: "description",
  risk: "risk",
  measure: "measure",
  indicator: "indicator",
};

const descriptionPlaceholderKey: Record<string, string> = {
  activity: "descriptionPlaceholderActivity",
  risk: "descriptionPlaceholderRisk",
  measure: "descriptionPlaceholderMeasure",
  indicator: "descriptionPlaceholderIndicator",
};

const titleKey: Record<string, { add: string; edit: string }> = {
  activity: { add: "addActivity", edit: "editActivity" },
  risk: { add: "addRisk", edit: "editRisk" },
  measure: { add: "addMeasure", edit: "editMeasure" },
  indicator: { add: "addIndicator", edit: "editIndicator" },
};

const AddEditItemDialog = ({
  open,
  kind,
  templateId,
  item,
  options,
  onCancel,
  onSaved,
}: AddEditItemDialogProps) => {
  const { t } = useTranslation(["common", "riskProfileTemplate"]);
  const { get, post, put } = useConnection();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const isEdit = Boolean(item);

  // A risk's links live on two join tables, so they only come back on the single-item
  // read - the list query cannot carry them. Fetched when the dialog opens for an edit.
  useEffect(() => {
    if (!open) return;
    form.resetFields();

    if (!item) return;

    if (kind === "risk") {
      (async () => {
        try {
          const response = await get(API_PATHS.RPT_ITEM_GET("risk", item.id));
          form.setFieldsValue({
            description: response?.data?.description ?? item.description,
            activityCode: response?.data?.activityCode ?? item.activityCode,
            sesStandards: response?.data?.sesStandards ?? item.sesStandards,
            measureCodes: response?.data?.measureCodes ?? [],
            indicatorCodes: response?.data?.indicatorCodes ?? [],
          });
        } catch {
          form.setFieldsValue(item);
        }
      })();
      return;
    }

    form.setFieldsValue(item);
  }, [open, item, kind, form, get]);

  const submit = async (values: any) => {
    setSaving(true);
    try {
      if (isEdit) {
        await put(API_PATHS.RPT_ITEM_UPDATE(kind), { id: item.id, ...values });
      } else {
        await post(API_PATHS.RPT_ITEM_CREATE(kind), { templateId, ...values });
      }
      message.success(t("riskProfileTemplate:saved"));
      await onSaved();
    } catch (error) {
      const serverMsg = (error as any)?.message;
      message.error(
        typeof serverMsg === "string" && serverMsg
          ? serverMsg
          : t("riskProfileTemplate:saveFailed")
      );
    } finally {
      setSaving(false);
    }
  };

  // A template is one per sector, and `options` is its open draft's active items, so a
  // match here is a duplicate within the sector. Only a warning: the same wording can be
  // legitimate, and the server does not forbid it. Compared case- and whitespace-
  // insensitively, and never against the item being edited.
  const watchedName = Form.useWatch("name", form);
  const watchedDescription = Form.useWatch("description", form);
  const duplicateOf = (() => {
    const field = kind === "activity" ? "name" : "description";
    const typed = kind === "activity" ? watchedName : watchedDescription;
    const normalise = (s?: string) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
    const wanted = normalise(typed);
    if (!wanted) return undefined;
    const pool: any[] = (options as any)?.[`${kind === "activity" ? "activities" : `${kind}s`}`] ?? [];
    return pool.find((o) => o.code !== item?.code && normalise(o[field]) === wanted);
  })();
  const duplicateWarning = duplicateOf
    ? t(`riskProfileTemplate:duplicateWarning${kind[0].toUpperCase()}${kind.slice(1)}`, {
        existing: duplicateOf[kind === "activity" ? "name" : "description"],
        code: duplicateOf.code,
      })
    : undefined;
  const duplicateProps = duplicateWarning
    ? { validateStatus: "warning" as const, help: duplicateWarning }
    : {};

  // `options` carries active items only, so a selected code missing from it is an
  // archived item the risk is still linked to. Saving keeps that link, so this is a
  // warning under the field, not an error. Not computed until options have loaded, or
  // every code would look archived.
  const watchedMeasureCodes: string[] | undefined = Form.useWatch("measureCodes", form);
  const watchedIndicatorCodes: string[] | undefined = Form.useWatch(
    "indicatorCodes",
    form
  );
  const watchedRiskCodes: string[] | undefined = Form.useWatch("riskCodes", form);
  const archivedLinksProps = (
    codes: string[] | undefined,
    pool: { code: string }[] | undefined
  ) => {
    if (!options) return {};
    const archived = (codes ?? []).filter((c) => !(pool ?? []).some((o) => o.code === c));
    return archived.length > 0
      ? {
          validateStatus: "warning" as const,
          help: t("riskProfileTemplate:archivedLinksWarning", {
            codes: archived.join(", "),
          }),
        }
      : {};
  };

  const required = [{ required: true, message: t("riskProfileTemplate:required") }];
  // Drives whether the needsWork band is REQUIRED - it is offered either way. The
  // server enforces the same rule.
  const indicatorType = Form.useWatch("type", form);

  return (
    <Modal
      open={open}
      title={
        <div className="popup-header">
          <div className="icon">
            {isEdit ? <EditOutlined /> : ADD_ICON[kind]}
          </div>
          <div>
            {t(`riskProfileTemplate:${titleKey[kind][isEdit ? "edit" : "add"]}`)}
          </div>
        </div>
      }
      className="popup-primary"
      onCancel={onCancel}
      footer={null}
      destroyOnClose
      width={640}
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={submit}
        className="dialog-form-left"
      >
        {isEdit && (
          <Form.Item label={t("riskProfileTemplate:code")}>
            {/* Never editable: a code is allocated once and is how every other version
                and every pinned report refers to this item. */}
            <Input value={item?.code} disabled />
          </Form.Item>
        )}

        {/* Activities alone carry a short name; it is what the tab and every activity
            picker show, leaving the description free to hold the detail. */}
        {kind === "activity" && (
          <Form.Item
            name="name"
            label={t("riskProfileTemplate:activityName")}
            rules={required}
            {...duplicateProps}
          >
            <Input
              maxLength={200}
              placeholder={t("riskProfileTemplate:namePlaceholderActivity")}
            />
          </Form.Item>
        )}

        <Form.Item
          name="description"
          label={t(`riskProfileTemplate:${descriptionLabelKey[kind]}`)}
          rules={required}
          {...(kind !== "activity" ? duplicateProps : {})}
        >
          {/* An activity's description holds the detail behind its name, so it keeps a text
              area. For a risk, measure or indicator this field IS the item, read as one line
              in every list and picker, so it is a single-line input like the activity name. */}
          {kind === "activity" ? (
            <Input.TextArea
              rows={3}
              maxLength={500}
              showCount
              placeholder={t(
                `riskProfileTemplate:${descriptionPlaceholderKey[kind]}`
              )}
            />
          ) : (
            <Input
              maxLength={200}
              placeholder={t(
                `riskProfileTemplate:${descriptionPlaceholderKey[kind]}`
              )}
            />
          )}
        </Form.Item>

        {/* The same links the risk dialog edits, from the other end: a measure is attached
            to risks, an indicator is suggested for them. Optional - an item may exist
            before any risk uses it. */}
        {(kind === "measure" || kind === "indicator") && (
          <Form.Item
            name="riskCodes"
            label={t(
              kind === "measure"
                ? "riskProfileTemplate:linkedRisks"
                : "riskProfileTemplate:suggestedFor"
            )}
            {...archivedLinksProps(watchedRiskCodes, options?.risks)}
          >
            <Select
              mode="multiple"
              optionFilterProp="label"
              placeholder={t("riskProfileTemplate:selectRisks")}
              options={(options?.risks ?? []).map((o) => ({
                value: o.code,
                label: `${o.code} · ${o.description}`,
              }))}
            />
          </Form.Item>
        )}

        {kind === "risk" && (
          <>
            <Form.Item
              name="activityCode"
              label={t("riskProfileTemplate:activity")}
              rules={required}
            >
              <Select
                optionFilterProp="label"
                showSearch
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
              {/* At least one is a hard rule at publish time, not just here. */}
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
            <Form.Item
              name="measureCodes"
              label={t("riskProfileTemplate:measures")}
              {...archivedLinksProps(watchedMeasureCodes, options?.measures)}
            >
              {/* Order is not meaningful for measures, so a plain multi-select. */}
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
              {...archivedLinksProps(watchedIndicatorCodes, options?.indicators)}
            >
              <IndicatorOrderSelect
                options={options?.indicators ?? []}
                placeholder={t("riskProfileTemplate:selectIndicators")}
                reorderHint={t("riskProfileTemplate:indicatorOrderHelp")}
              />
            </Form.Item>
          </>
        )}

        {kind === "indicator" && (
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
              {/* Free text, not a number: real targets read "100%", "Zero",
                  "Set by project". */}
              <Input
                maxLength={500}
                placeholder={t("riskProfileTemplate:targetPlaceholder")}
              />
            </Form.Item>
            <Form.Item
              name="meansOfVerification"
              label={t("riskProfileTemplate:meansOfVerification")}
            >
              {/* Suggestions, not a restriction - mode="tags" still takes free text,
                  because SES defines no controlled list of its own. */}
              <Select
                mode="tags"
                tokenSeparators={[";"]}
                placeholder={t("riskProfileTemplate:meansOfVerificationPlaceholder")}
                options={MEANS_OF_VERIFICATION_SUGGESTIONS.map((v) => ({
                  value: v,
                  label: v,
                }))}
              />
            </Form.Item>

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

            {/* The scoring bands a developer's reported value is checked against. */}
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
            {/* Offered for both scoring types. A progressive indicator is defined by
                its middle band so it must have one; a pass_fail indicator may still
                describe what partial progress looks like, so there it is optional. */}
            <Form.Item
              name={["criteria", "needsWork"]}
              label={t("riskProfileTemplate:criteriaNeedsWork")}
              rules={
                indicatorType === RiskIndicatorType.PROGRESSIVE ? required : undefined
              }
            >
              <Input.TextArea
                rows={2}
                maxLength={500}
                showCount
                placeholder={t("riskProfileTemplate:criteriaNeedsWorkPlaceholder")}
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
                placeholder={t("riskProfileTemplate:dataSourceHintPlaceholder")}
              />
            </Form.Item>
          </>
        )}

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
            {t("riskProfileTemplate:submit")}
          </Button>
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default AddEditItemDialog;
