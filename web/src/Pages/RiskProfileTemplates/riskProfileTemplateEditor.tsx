/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Col,
  Modal,
  Row,
  Select,
  Space,
  Tabs,
  Tag,
  message,
} from "antd";
import {
  ArrowLeftOutlined,
  ExclamationCircleOutlined,
  PlusOutlined,
} from "@ant-design/icons";

import { useConnection } from "../../Context/ConnectionContext/connectionContext";
import { useArticle6Permissions } from "../../Components/Common/hooks/useArticle6Permissions";
import RequireDnaAccess from "../../Components/Common/AccessControl/RequireDnaAccess";
import { API_PATHS } from "../../Config/apiConfig";
import { RISK_PROFILE_VERSION_STATUS_COLORS } from "../../Definitions/Enums/riskProfileTemplate";
import {
  RiskProfileOptions,
  RiskProfileTemplateDetail,
} from "./Interfaces/riskProfileTemplate.interface";
import ItemTab from "./Components/itemTab";
import ReviewQueueTab from "./Components/reviewQueueTab";
import PublishVersionDialog from "./Dialogs/publishVersion";
import "./riskProfileTemplate.scss";
import "../../Styles/common.table.scss";

// The editor for one sector's template.
//
// Everything hangs off which version is in view. Only the open DRAFT is editable, and that
// is the backend's rule rather than this component's: every write resolves its target
// version from the template's draftVersionId, so a stale tab cannot write into a published
// version even if its buttons were somehow enabled. This page reflects that rule instead
// of being the thing that enforces it.
const RiskProfileTemplateEditor = () => {
  const { templateId } = useParams();
  const navigate = useNavigate();
  const { t } = useTranslation(["common", "riskProfileTemplate"]);
  const { get, post, put } = useConnection();
  const { canManage } = useArticle6Permissions();

  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<RiskProfileTemplateDetail | null>(null);
  const [viewingVersionId, setViewingVersionId] = useState<string | undefined>();
  const [options, setOptions] = useState<RiskProfileOptions | null>(null);
  // Every tab reads this and refetches when it moves, so a change made on one tab is
  // seen by the others - see refresh().
  const [refreshToken, setRefreshToken] = useState(0);
  const [pendingReviews, setPendingReviews] = useState(0);
  const [busy, setBusy] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [activeTab, setActiveTab] = useState("activity");

  const template = detail?.template;
  const viewing = detail?.viewingVersion ?? null;
  const draftVersionId = template?.draftVersionId;

  // The one predicate the whole page keys off: is the version on screen the open draft?
  const isEditingDraft = Boolean(
    canManage && viewing && draftVersionId && viewing.versionId === draftVersionId
  );

  const fail = useCallback(
    (error: unknown, fallbackKey: string) => {
      const serverMsg = (error as any)?.message;
      message.error(
        typeof serverMsg === "string" && serverMsg
          ? serverMsg
          : t(`riskProfileTemplate:${fallbackKey}`)
      );
    },
    [t]
  );

  const loadTemplate = useCallback(
    async (versionId?: string) => {
      if (!templateId) return;
      setLoading(true);
      try {
        const response = await get(API_PATHS.RPT_GET(templateId, versionId));
        const data: RiskProfileTemplateDetail = response?.data;
        setDetail(data);
        setViewingVersionId(data?.viewingVersion?.versionId);
      } catch (error) {
        fail(error, "loadFailed");
      } finally {
        setLoading(false);
      }
    },
    [templateId, get, fail]
  );

  // Pickers are per-version: an option list from the wrong version would offer codes the
  // API then refuses, since every reference must be intra-version.
  const loadOptions = useCallback(
    async (versionId?: string) => {
      if (!versionId) {
        setOptions(null);
        return;
      }
      try {
        const response = await get(API_PATHS.RPT_ITEM_OPTIONS(versionId));
        setOptions(response?.data ?? null);
      } catch {
        setOptions(null);
      }
    },
    [get]
  );

  // Root/Admin only, as the queue itself is: the review queue is a separate CASL
  // subject from the template, so a DNA Manager - who may read the template - must not
  // be shown a count of developers' submitted entries.
  const loadPendingCount = useCallback(async () => {
    if (!templateId || !canManage) return;
    try {
      const response = await get(API_PATHS.RPT_REVIEW_PENDING_COUNT(templateId));
      setPendingReviews(response?.data?.pending ?? 0);
    } catch {
      setPendingReviews(0);
    }
  }, [templateId, canManage, get]);

  useEffect(() => {
    loadTemplate();
  }, [loadTemplate]);

  useEffect(() => {
    loadOptions(viewing?.versionId);
  }, [viewing?.versionId, loadOptions]);

  useEffect(() => {
    loadPendingCount();
  }, [loadPendingCount]);

  // Every item mutation calls this: the counts in the header, the version's lastSaved
  // stamp and the pickers all move when an item does.
  //
  // The token goes last, once the pickers hold the new content: it is what makes the
  // tabs refetch, and they are what the mutation is usually not on. Linking a measure
  // to a risk is written from the Risks tab but read as a column on the Measures and
  // Indicators tabs, which are already mounted and would otherwise keep showing the
  // rows they loaded when they were first opened.
  const refresh = useCallback(async () => {
    await loadTemplate(viewingVersionId);
    await loadOptions(viewingVersionId);
    setRefreshToken((n) => n + 1);
  }, [loadTemplate, loadOptions, viewingVersionId]);

  const createDraft = async () => {
    setBusy(true);
    try {
      const response = await post(API_PATHS.RPT_CREATE_DRAFT, { templateId });
      message.success(
        t("riskProfileTemplate:draftCreated", {
          number: response?.data?.versionNumber,
        })
      );
      await loadTemplate(response?.data?.versionId);
    } catch (error) {
      fail(error, "saveFailed");
    } finally {
      setBusy(false);
    }
  };

  const discardDraft = async () => {
    setDiscarding(true);
    try {
      await put(API_PATHS.RPT_DISCARD_DRAFT, { templateId });
      setDiscardOpen(false);
      message.success(t("riskProfileTemplate:draftDiscarded"));
      // Falls back to the active version, which is all that is left to look at.
      await loadTemplate();
      // Discarding returns any review entry that had been folded into the draft to
      // Pending, so the queue badge under-reports until it is read again.
      await loadPendingCount();
    } catch (error) {
      fail(error, "saveFailed");
    } finally {
      setDiscarding(false);
    }
  };

  const versionOptions = useMemo(
    () =>
      (detail?.versions ?? []).map((v) => ({
        value: v.versionId,
        label: `${t("riskProfileTemplate:versionLabel", {
          number: v.versionNumber,
        })} · ${t(`riskProfileTemplate:status${v.status}`)}`,
      })),
    [detail?.versions, t]
  );

  const itemTabs = [
    { key: "activity", labelKey: "tabActivities", count: detail?.counts?.activities },
    { key: "risk", labelKey: "tabRisks", count: detail?.counts?.risks },
    { key: "measure", labelKey: "tabMeasures", count: detail?.counts?.measures },
    { key: "indicator", labelKey: "tabIndicators", count: detail?.counts?.indicators },
  ];

  return (
    <RequireDnaAccess>
      <div className="risk-profile-template-container">
        <div className="title-bar">
          <Row justify="space-between" align="middle">
            <Col>
              <Space align="center">
                <Button
                  type="text"
                  icon={<ArrowLeftOutlined />}
                  onClick={() => navigate("/safeguards/riskProfileTemplate")}
                />
                <span className="body-title">
                  {template
                    ? t("riskProfileTemplate:editorTitle", { sector: template.sector })
                    : ""}
                </span>
                {viewing && (
                  <Tag
                    color={
                      RISK_PROFILE_VERSION_STATUS_COLORS[viewing.status] ?? "default"
                    }
                  >
                    {t("riskProfileTemplate:versionLabel", {
                      number: viewing.versionNumber,
                    })}{" "}
                    · {t(`riskProfileTemplate:status${viewing.status}`)}
                  </Tag>
                )}
              </Space>
            </Col>
            <Col>
              <Space>
                <span className="muted">{t("riskProfileTemplate:viewingVersion")}</span>
                <Select
                  style={{ minWidth: 220 }}
                  value={viewingVersionId}
                  options={versionOptions}
                  loading={loading}
                  onChange={(value) => {
                    setViewingVersionId(value);
                    loadTemplate(value);
                  }}
                />
                {canManage && !draftVersionId && (
                  <Button
                    icon={<PlusOutlined />}
                    loading={busy}
                    onClick={createDraft}
                    // A draft can only be opened from a published version; a template
                    // whose V1 has never been published already has its draft.
                    disabled={!template?.activeVersionId}
                  >
                    {t("riskProfileTemplate:createDraft")}
                  </Button>
                )}
                {isEditingDraft && (
                  <>
                    {/* Only offered once something has been published: discarding the V1
                        draft would leave the sector with no template at all, which the
                        backend refuses. */}
                    {template?.activeVersionId && (
                      <Button danger onClick={() => setDiscardOpen(true)}>
                        {t("riskProfileTemplate:discardDraft")}
                      </Button>
                    )}
                    <Button type="primary" onClick={() => setPublishOpen(true)}>
                      {t("riskProfileTemplate:publish")}
                    </Button>
                  </>
                )}
              </Space>
            </Col>
          </Row>
          <div className="editor-status-bar">
            {viewing?.lastSavedTime && (
              <span>
                {t("riskProfileTemplate:lastSavedBy", {
                  time: new Date(Number(viewing.lastSavedTime)).toLocaleString(),
                  user: viewing.lastSavedBy ?? "—",
                })}
              </span>
            )}
          </div>
        </div>

        <div className="content-card">
          <Tabs
            activeKey={activeTab}
            onChange={setActiveTab}
            items={[
              ...itemTabs.map((tab) => ({
                key: tab.key,
                label: (
                  <span>
                    {t(`riskProfileTemplate:${tab.labelKey}`)}
                    {typeof tab.count === "number" ? ` (${tab.count})` : ""}
                  </span>
                ),
                children: (
                  <ItemTab
                    kind={tab.key as any}
                    versionId={viewing?.versionId}
                    templateId={templateId}
                    sector={template?.sector}
                    editable={isEditingDraft}
                    options={options}
                    refreshToken={refreshToken}
                    onChanged={refresh}
                  />
                ),
              })),
              // Root/Admin only. The item tabs above are shown to the whole DNA
              // block and simply turn read-only, but the review queue is a
              // different CASL subject on the backend (Manage, Root/Admin) rather
              // than a read-only view of the same one - a DNA Manager querying it
              // gets a 403, so the tab is absent for them rather than disabled.
              ...(canManage
                ? [
                    {
                      key: "reviewQueue",
                      label: (
                        <span>
                          {t("riskProfileTemplate:tabReviewQueue")}{" "}
                          {pendingReviews > 0 && <Badge count={pendingReviews} />}
                        </span>
                      ),
                      children: (
                        <ReviewQueueTab
                          templateId={templateId}
                          hasOpenDraft={Boolean(draftVersionId)}
                          editable
                          options={options}
                          refreshToken={refreshToken}
                          onChanged={async () => {
                            await refresh();
                            await loadPendingCount();
                          }}
                        />
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </div>

        {viewing && (
          <PublishVersionDialog
            open={publishOpen}
            templateId={templateId}
            versionId={viewing.versionId}
            versionNumber={viewing.versionNumber}
            releaseNote={viewing.releaseNote}
            onCancel={() => setPublishOpen(false)}
            onPublished={async () => {
              setPublishOpen(false);
              message.success(
                t("riskProfileTemplate:published", { number: viewing.versionNumber })
              );
              await loadTemplate();
            }}
          />
        )}

        {/* The system's own confirm-a-destructive-action modal rather than
            Modal.confirm: antd's confirm centres its title and body and places the
            icon off to one side, which matches nothing else in the app. */}
        <Modal
          open={discardOpen}
          title={
            <div className="popup-header">
              <div className="icon">
                <ExclamationCircleOutlined />
              </div>
              <div>{t("riskProfileTemplate:discardDraft")}</div>
            </div>
          }
          className="popup-danger"
          width={Math.min(480, window.innerWidth)}
          centered
          onCancel={() => setDiscardOpen(false)}
          footer={null}
          destroyOnClose
        >
          <p className="modal-help">
            {t("riskProfileTemplate:discardDraftConfirm", {
              number: viewing?.versionNumber,
            })}
          </p>
          <div className="dialog-form-left">
            {/* The sibling dialogs get this gap from the Form.Item the buttons sit in.
                There is no form here, so it is set directly. */}
            <div className="footer" style={{ marginTop: 24 }}>
              <Button htmlType="button" onClick={() => setDiscardOpen(false)}>
                {t("riskProfileTemplate:cancel")}
              </Button>
              <Button
                className="mg-left-2"
                type="primary"
                loading={discarding}
                onClick={discardDraft}
              >
                {t("riskProfileTemplate:discardDraft")}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    </RequireDnaAccess>
  );
};

export default RiskProfileTemplateEditor;
