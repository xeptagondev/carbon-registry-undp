/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Input, Modal, message } from "antd";
import { UndoOutlined } from "@ant-design/icons";

import { useConnection } from "../../../Context/ConnectionContext/connectionContext";
import { API_PATHS } from "../../../Config/apiConfig";
import { RiskProfileItemKind } from "../../../Definitions/Enums/riskProfileTemplate";

interface RestoreItemDialogProps {
  // null closes the dialog; a row opens it for that row.
  item: any | null;
  kind: RiskProfileItemKind;
  onCancel: () => void;
  onRestored: () => Promise<void> | void;
}

// Restoring puts an archived item back into the template. The reason it was archived is
// shown first, so whoever restores it sees why it was taken out before undoing that.
const RestoreItemDialog = ({ item, kind, onCancel, onRestored }: RestoreItemDialogProps) => {
  const { t } = useTranslation(["common", "riskProfileTemplate"]);
  const { put } = useConnection();
  const [saving, setSaving] = useState(false);

  const restore = async () => {
    setSaving(true);
    try {
      await put(API_PATHS.RPT_ITEM_UNARCHIVE, { id: item.id, kind });
      message.success(t("riskProfileTemplate:saved"));
      await onRestored();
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

  return (
    <Modal
      open={Boolean(item)}
      title={
        <div className="popup-header">
          <div className="icon">
            <UndoOutlined />
          </div>
          <div>{t("riskProfileTemplate:restoreTitle", { code: item?.code ?? "" })}</div>
        </div>
      }
      className="popup-primary"
      width={Math.min(480, window.innerWidth)}
      centered
      onCancel={onCancel}
      footer={null}
      destroyOnClose
    >
      <div className="dialog-form-left">
        <p className="modal-help" style={{ textAlign: "center" }}>
          {t("riskProfileTemplate:restoreHelp")}
        </p>
        <div className="muted">{t("riskProfileTemplate:archiveRemark")}</div>
        <Input.TextArea
          rows={3}
          value={item?.archiveReason ?? ""}
          disabled
          style={{ marginTop: 4, marginBottom: 16 }}
        />
        <div className="footer">
          <Button htmlType="button" onClick={onCancel}>
            {t("riskProfileTemplate:cancel")}
          </Button>
          <Button className="mg-left-2" type="primary" loading={saving} onClick={restore}>
            {t("riskProfileTemplate:unarchive")}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export default RestoreItemDialog;
