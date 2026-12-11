/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Form, Input, Modal, message } from "antd";
import { ExclamationCircleOutlined } from "@ant-design/icons";

import { useConnection } from "../../../Context/ConnectionContext/connectionContext";
import { API_PATHS } from "../../../Config/apiConfig";
import { RiskProfileItemKind } from "../../../Definitions/Enums/riskProfileTemplate";

interface ArchiveItemDialogProps {
  // null closes the dialog; a row opens it for that row.
  item: any | null;
  kind: RiskProfileItemKind;
  onCancel: () => void;
  onArchived: () => Promise<void> | void;
}

// Archiving is the only way content leaves a template, and the reason travels with it
// into the publish diff and the project-side history - so the reason is required, not
// optional, and the dialog says what archiving does and does not do.
const ArchiveItemDialog = ({
  item,
  kind,
  onCancel,
  onArchived,
}: ArchiveItemDialogProps) => {
  const { t } = useTranslation(["common", "riskProfileTemplate"]);
  const { put } = useConnection();
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);

  const submit = async (values: any) => {
    setSaving(true);
    try {
      await put(API_PATHS.RPT_ITEM_ARCHIVE, {
        id: item.id,
        kind,
        reason: values.reason,
      });
      message.success(t("riskProfileTemplate:saved"));
      await onArchived();
    } catch (error) {
      // Carries the backend's own message, which for an activity names the risks still
      // active on it - that list is the whole point of the refusal.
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

  return (
    <Modal
      open={Boolean(item)}
      title={
        <div className="popup-header">
          <div className="icon">
            <ExclamationCircleOutlined />
          </div>
          <div>{t("riskProfileTemplate:archiveTitle", { code: item?.code ?? "" })}</div>
        </div>
      }
      className="popup-danger"
      width={Math.min(480, window.innerWidth)}
      centered
      onCancel={onCancel}
      footer={null}
      destroyOnClose
      afterClose={() => form.resetFields()}
    >
      <p className="modal-help">{t("riskProfileTemplate:archiveHelp")}</p>
      <Form
        form={form}
        layout="vertical"
        onFinish={submit}
        className="dialog-form-left"
      >
        <Form.Item
          name="reason"
          label={t("riskProfileTemplate:archiveReason")}
          rules={[{ required: true, message: t("riskProfileTemplate:required") }]}
        >
          <Input.TextArea
            rows={3}
            maxLength={500}
            showCount
            placeholder={t("riskProfileTemplate:archiveReasonPlaceholder")}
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
            {t("riskProfileTemplate:archive")}
          </Button>
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default ArchiveItemDialog;
