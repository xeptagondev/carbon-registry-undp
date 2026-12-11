/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Alert,
  Button,
  Col,
  Empty,
  Row,
  Space,
  Switch,
  Table,
  Tag,
  message,
} from "antd";

import { useConnection } from "../../../Context/ConnectionContext/connectionContext";
import { API_PATHS } from "../../../Config/apiConfig";
import {
  RISK_PROFILE_REVIEW_STATUS_COLORS,
  RiskProfileReviewStatus,
} from "../../../Definitions/Enums/riskProfileTemplate";
import {
  RiskProfileOptions,
  RiskProfileReviewEntry,
} from "../Interfaces/riskProfileTemplate.interface";
import ReviewDecisionDialog from "../Dialogs/reviewDecision";

interface ReviewQueueTabProps {
  templateId?: string;
  hasOpenDraft: boolean;
  editable: boolean;
  options: RiskProfileOptions | null;
  // Bumped by the editor after anything changes. Discarding a draft returns the entries
  // it had folded in to Pending, which this tab has no other way of hearing about.
  refreshToken: number;
  onChanged: () => Promise<void> | void;
}

// The registry's inbox of developers' free-text "Other" entries.
//
// Step 1 has no producer - the project-side risk register arrives in step 2 - so this tab
// is expected to be empty, and its empty state says so rather than looking broken.
const ReviewQueueTab = ({
  templateId,
  hasOpenDraft,
  editable,
  options,
  refreshToken,
  onChanged,
}: ReviewQueueTabProps) => {
  const { t } = useTranslation(["common", "riskProfileTemplate"]);
  const { post } = useConnection();

  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<RiskProfileReviewEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  const [pendingOnly, setPendingOnly] = useState(true);
  // Server-side, as paging is: sorting the page in hand would reorder ten rows rather
  // than the queue.
  const [sortField, setSortField] = useState<string>();
  const [sortOrder, setSortOrder] = useState<string>();
  const [deciding, setDeciding] = useState<RiskProfileReviewEntry | null>(null);

  const fetchRows = useCallback(async () => {
    // Read so the dependency is honest to eslint as well as to React: it is the token
    // CHANGING that must refetch, not its value, which is never used.
    void refreshToken;
    if (!templateId) return;
    setLoading(true);
    try {
      const response = await post(API_PATHS.RPT_REVIEW_QUERY, {
        page,
        size,
        templateId,
        pendingOnly,
        // No sort means the server's own: newest submission first.
        ...(sortField && sortOrder
          ? { sort: { key: sortField, order: sortOrder } }
          : {}),
      });
      setRows(response?.data ?? []);
      setTotal(response?.response?.data?.total ?? response?.data?.length ?? 0);
    } catch (error) {
      const serverMsg = (error as any)?.message;
      message.error(
        typeof serverMsg === "string" && serverMsg
          ? serverMsg
          : t("riskProfileTemplate:loadFailed")
      );
    } finally {
      setLoading(false);
    }
  }, [
    templateId,
    page,
    size,
    pendingOnly,
    sortField,
    sortOrder,
    refreshToken,
    post,
    t,
  ]);

  useEffect(() => {
    fetchRows();
  }, [fetchRows]);

  const columns = [
    {
      title: t("riskProfileTemplate:reviewSubmittedText"),
      dataIndex: "submittedText",
      key: "submittedText",
      sorter: true,
      render: (text: string, row: RiskProfileReviewEntry) => (
        <Space direction="vertical" size={0}>
          <span>{text}</span>
          <span className="muted">
            {row.itemType}
            {row.linkedToCodes?.length
              ? ` · ${t("riskProfileTemplate:reviewLinkedTo")} ${row.linkedToCodes.join(
                  ", "
                )}`
              : ""}
          </span>
        </Space>
      ),
    },
    {
      title: t("riskProfileTemplate:reviewProject"),
      dataIndex: "projectRefId",
      key: "projectRefId",
      sorter: true,
      width: 180,
      render: (ref: string, row: RiskProfileReviewEntry) => (
        <Space direction="vertical" size={0}>
          <span>{row.projectName || ref}</span>
          <span className="muted">{ref}</span>
        </Space>
      ),
    },
    {
      title: t("riskProfileTemplate:reviewPinnedVersion"),
      dataIndex: "pinnedVersionNumber",
      key: "pinnedVersionNumber",
      sorter: true,
      width: 140,
      render: (n: number, row: RiskProfileReviewEntry) =>
        n ? (
          <span>
            {t("riskProfileTemplate:versionLabel", { number: n })} · {row.reportType}
          </span>
        ) : (
          <span className="muted">{row.reportType}</span>
        ),
    },
    {
      title: t("riskProfileTemplate:reviewSubmittedBy"),
      dataIndex: "submittedBy",
      key: "submittedBy",
      sorter: true,
      width: 180,
      render: (by: string, row: RiskProfileReviewEntry) => (
        <Space direction="vertical" size={0}>
          <span>{by}</span>
          <span className="muted">
            {new Date(Number(row.submittedTime)).toLocaleDateString()}
          </span>
        </Space>
      ),
    },
    {
      title: t("riskProfileTemplate:status"),
      dataIndex: "status",
      key: "status",
      sorter: true,
      width: 160,
      render: (status: string, row: RiskProfileReviewEntry) => (
        <Space direction="vertical" size={0}>
          <Tag color={RISK_PROFILE_REVIEW_STATUS_COLORS[status] ?? "default"}>
            {status}
          </Tag>
          {row.resultingItemCode && (
            <span className="muted">
              {t("riskProfileTemplate:reviewResultingItem", {
                code: row.resultingItemCode,
              })}
            </span>
          )}
          {row.rejectReason && <span className="muted">{row.rejectReason}</span>}
        </Space>
      ),
    },
    {
      title: "",
      key: "actions",
      width: 120,
      render: (_: any, row: RiskProfileReviewEntry) =>
        editable && row.status === RiskProfileReviewStatus.PENDING ? (
          <Button size="small" onClick={() => setDeciding(row)}>
            {t("riskProfileTemplate:review")}
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="review-queue-tab">
      <p className="muted">{t("riskProfileTemplate:reviewQueueDescription")}</p>

      {/* Adding an entry needs a draft, so saying so up front beats a 409 on the
          reviewer's first click. */}
      {editable && !hasOpenDraft && rows.length > 0 && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message={t("riskProfileTemplate:reviewNeedsDraft")}
        />
      )}

      <Row justify="end" align="middle" style={{ marginBottom: 16 }}>
        <Col>
          <Space size={4}>
            <Switch
              size="small"
              checked={!pendingOnly}
              onChange={(checked) => {
                setPendingOnly(!checked);
                setPage(1);
              }}
            />
            {/* Decided entries are kept as the audit trail of what the registry did with
                each submission. */}
            <span className="muted">{t("riskProfileTemplate:showAll")}</span>
          </Space>
        </Col>
      </Row>

      <Table
        dataSource={rows}
        columns={columns}
        className="common-table-class"
        rowKey="entryId"
        loading={loading}
        locale={{
          emptyText: (
            <Empty description={t("riskProfileTemplate:reviewQueueEmpty")} />
          ),
        }}
        pagination={{
          current: page,
          pageSize: size,
          total,
          onChange: (nextPage, nextSize) => {
            setPage(nextPage);
            setSize(nextSize || 10);
          },
        }}
        onChange={(_pagination, _filters, sorter: any) => {
          const order =
            sorter?.order === "ascend"
              ? "ASC"
              : sorter?.order === "descend"
              ? "DESC"
              : undefined;
          setSortOrder(order);
          setSortField(order ? sorter.columnKey : undefined);
          setPage(1);
        }}
      />

      <ReviewDecisionDialog
        entry={deciding}
        hasOpenDraft={hasOpenDraft}
        options={options}
        onCancel={() => setDeciding(null)}
        onDecided={async () => {
          setDeciding(null);
          await onChanged();
        }}
      />
    </div>
  );
};

export default ReviewQueueTab;
