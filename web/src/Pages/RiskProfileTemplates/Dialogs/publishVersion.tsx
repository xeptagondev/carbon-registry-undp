/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Button, Form, Input, List, Modal, Space, Spin, Tag, message } from "antd";
import { RocketOutlined } from "@ant-design/icons";

import { useConnection } from "../../../Context/ConnectionContext/connectionContext";
import { API_PATHS } from "../../../Config/apiConfig";
import { RiskProfileVersionDiff } from "../Interfaces/riskProfileTemplate.interface";

interface PublishVersionDialogProps {
  open: boolean;
  templateId?: string;
  versionId: string;
  versionNumber: number;
  releaseNote?: string;
  onCancel: () => void;
  onPublished: () => Promise<void> | void;
}

// Shows the computed diff before publishing, because publishing is what projects start
// reading - and an empty publish is refused by the API so the version number cannot be
// inflated by an accidental click.
const PublishVersionDialog = ({
  open,
  templateId,
  versionId,
  versionNumber,
  releaseNote,
  onCancel,
  onPublished,
}: PublishVersionDialogProps) => {
  const { t } = useTranslation(["common", "riskProfileTemplate"]);
  const { get, put } = useConnection();

  const [loading, setLoading] = useState(false);
  const [diff, setDiff] = useState<RiskProfileVersionDiff | null>(null);
  const [note, setNote] = useState(releaseNote ?? "");
  const [publishing, setPublishing] = useState(false);

  const loadPreview = useCallback(async () => {
    if (!open || !templateId) return;
    setLoading(true);
    try {
      const response = await get(API_PATHS.RPT_PUBLISH_PREVIEW(templateId, versionId));
      setDiff(response?.data ?? null);
    } catch {
      setDiff(null);
    } finally {
      setLoading(false);
    }
  }, [open, templateId, versionId, get]);

  useEffect(() => {
    loadPreview();
    setNote(releaseNote ?? "");
  }, [loadPreview, releaseNote]);

  const publish = async () => {
    setPublishing(true);
    try {
      await put(API_PATHS.RPT_PUBLISH, { versionId, releaseNote: note || undefined });
      await onPublished();
    } catch (error) {
      const serverMsg = (error as any)?.message;
      message.error(
        typeof serverMsg === "string" && serverMsg
          ? serverMsg
          : t("riskProfileTemplate:saveFailed")
      );
    } finally {
      setPublishing(false);
    }
  };

  const section = (
    titleKey: string,
    entries: RiskProfileVersionDiff["added"],
    color?: string
  ) =>
    entries.length > 0 && (
      <List
        size="small"
        header={<strong>{t(`riskProfileTemplate:${titleKey}`)}</strong>}
        dataSource={entries}
        renderItem={(entry) => (
          <List.Item>
            <Space align="start">
              <Tag color={color}>{entry.code}</Tag>
              <div>
                {/* An activity is named the same way here as in every other list. */}
                <div>{entry.name ?? entry.description}</div>
                {entry.changedFields && entry.changedFields.length > 0 && (
                  // Under the item name, so a long name keeps the full width. Which
                  // fields changed, by label - not what they changed from or to.
                  // defaultValue keeps an unmapped key readable rather than showing a
                  // translation key.
                  <div className="muted">
                    {t("riskProfileTemplate:changedFieldsLabel")}{" "}
                    {entry.changedFields
                      .map((f) =>
                        t(`riskProfileTemplate:changedField_${f}`, { defaultValue: f })
                      )
                      .join(", ")}
                  </div>
                )}
                {entry.archiveReason && (
                  <div className="muted">— {entry.archiveReason}</div>
                )}
              </div>
            </Space>
          </List.Item>
        )}
      />
    );

  // Warnings are translated here from a code and args rather than shown as a sentence the
  // API worded, so they follow the user's language like everything else on the page.
  const warningText = (code: string, args: any[]) => {
    const key = `warning${code.charAt(0).toUpperCase()}${code.slice(1)}`;
    return t(`riskProfileTemplate:${key}`, { code: args?.[0] });
  };

  return (
    <Modal
      open={open}
      title={
        <div className="popup-header">
          <div className="icon">
            <RocketOutlined />
          </div>
          <div>{t("riskProfileTemplate:publishTitle", { number: versionNumber })}</div>
        </div>
      }
      className="popup-primary"
      onCancel={onCancel}
      width={720}
      footer={null}
      destroyOnClose
    >
      {loading ? (
        <Spin />
      ) : !diff ? null : diff.isEmpty ? (
        <>
          <Alert type="info" message={t("riskProfileTemplate:publishNothing")} />
          <Form.Item className="footer" style={{ marginTop: 16 }}>
            <Button htmlType="button" onClick={onCancel}>
              {t("riskProfileTemplate:cancel")}
            </Button>
          </Form.Item>
        </>
      ) : (
        <Form layout="vertical" onFinish={publish} className="dialog-form-left">
          <Space
            direction="vertical"
            style={{ width: "100%" }}
            size="middle"
          >
            {section("publishAdded", diff.added, "green")}
            {section("publishEdited", diff.edited, "blue")}
            {section("publishArchived", diff.archived, "default")}

            {/* Advisory, never blocking: an activity with no risks and a risk with no
                measure are legitimate transient states, and blocking them would make
                incremental drafting unworkable. */}
            {diff.warnings.length > 0 && (
              <Alert
                type="warning"
                message={t("riskProfileTemplate:publishWarnings")}
                description={
                  <ul>
                    {diff.warnings.map((w, i) => (
                      <li key={`${w.code}-${i}`}>{warningText(w.code, w.args)}</li>
                    ))}
                  </ul>
                }
              />
            )}

            <div>
              <div className="muted">{t("riskProfileTemplate:releaseNote")}</div>
              <Input.TextArea
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("riskProfileTemplate:releaseNotePlaceholder")}
              />
            </div>
          </Space>

          {/* 24px above the buttons, the same gap antd's default Form.Item margin gives
              the footer in the other popups - this dialog's fields are not Form.Items,
              so the margin has to be stated rather than inherited. */}
          <Form.Item className="footer" style={{ marginTop: 24, marginBottom: 0 }}>
            <Button htmlType="button" onClick={onCancel}>
              {t("riskProfileTemplate:cancel")}
            </Button>
            <Button
              className="mg-left-2"
              type="primary"
              htmlType="submit"
              loading={publishing}
            >
              {t("riskProfileTemplate:publish")}
            </Button>
          </Form.Item>
        </Form>
      )}
    </Modal>
  );
};

export default PublishVersionDialog;
