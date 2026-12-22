/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Col,
  List,
  Modal,
  Popover,
  Row,
  Select,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import {
  EditOutlined,
  EllipsisOutlined,
  EyeOutlined,
  PlusOutlined,
} from "@ant-design/icons";

import { useConnection } from "../../Context/ConnectionContext/connectionContext";
import { useArticle6Permissions } from "../../Components/Common/hooks/useArticle6Permissions";
import RequireDnaAccess from "../../Components/Common/AccessControl/RequireDnaAccess";
import { TimedPageInfoTitle } from "../../Components/Common/TimedPageInfoTitle/TimedPageInfoTitle";
import { API_PATHS } from "../../Config/apiConfig";
import "./riskProfileTemplate.scss";
import "../../Styles/common.table.scss";

// One row per sector template, read from the summary view so the item counts come back
// with the page rather than one query per row.
const RiskProfileTemplateList = () => {
  const navigate = useNavigate();
  const { t } = useTranslation(["common", "riskProfileTemplate"]);
  const { post, get } = useConnection();
  const { canManage } = useArticle6Permissions();

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  // Sorting is server-side (columns declare `sorter: true`), so the chosen column has to
  // be fed back into the query - the table only holds one slice.
  const [sortField, setSortField] = useState("sector");
  const [sortOrder, setSortOrder] = useState<"ASC" | "DESC">("ASC");

  const [availableSectors, setAvailableSectors] = useState<string[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [chosenSector, setChosenSector] = useState<string | undefined>();

  const versionTag = (status: string, number?: number) =>
    number ? (
      <Tag color={status === "draft" ? "orange" : "green"}>
        {t("riskProfileTemplate:versionLabel", { number })}
      </Tag>
    ) : (
      <span className="muted">
        {status === "draft"
          ? t("riskProfileTemplate:noDraft")
          : t("riskProfileTemplate:noActiveVersion")}
      </span>
    );

  const openTemplate = (templateId: string) =>
    navigate(`/safeguards/riskProfileTemplate/${templateId}`);

  // The three-dot row menu, as Popover + List with the global `.action-menu` styling -
  // the same interaction as User and Company management. Deliberately not a whole-row
  // click: every other table in the system puts its row actions here.
  //
  // One item, because there is one destination: the editor opens whichever version is
  // relevant - the draft when one is open, otherwise the published version - so the label
  // says which of those the user is about to get rather than offering two routes to the
  // same screen.
  const actionMenu = (record: any) => {
    const canEditDraft = canManage && Boolean(record.draftVersionId);
    return (
      <List
        className="action-menu"
        size="small"
        dataSource={[
          canEditDraft
            ? {
                text: t("riskProfileTemplate:openDraft", {
                  number: record.draftVersionNumber,
                }),
                icon: <EditOutlined />,
                click: () => openTemplate(record.templateId),
              }
            : {
                text: t("riskProfileTemplate:openTemplate"),
                icon: <EyeOutlined />,
                click: () => openTemplate(record.templateId),
              },
        ]}
        renderItem={(item) => (
          <List.Item onClick={item.click}>
            <Typography.Text className="action-icon">{item.icon}</Typography.Text>
            <span>{item.text}</span>
          </List.Item>
        )}
      />
    );
  };

  const columns = [
    {
      title: t("riskProfileTemplate:columnSector"),
      dataIndex: "sector",
      key: "sector",
      sorter: true,
    },
    {
      title: t("riskProfileTemplate:columnActiveVersion"),
      dataIndex: "activeVersionNumber",
      key: "activeVersionNumber",
      sorter: true,
      render: (n: number) => versionTag("active", n),
    },
    {
      title: t("riskProfileTemplate:columnDraft"),
      dataIndex: "draftVersionNumber",
      key: "draftVersionNumber",
      render: (n: number) => versionTag("draft", n),
    },
    {
      title: t("riskProfileTemplate:columnActivities"),
      dataIndex: "activityCount",
      key: "activityCount",
      sorter: true,
    },
    {
      title: t("riskProfileTemplate:columnRisks"),
      dataIndex: "riskCount",
      key: "riskCount",
      sorter: true,
    },
    {
      title: t("riskProfileTemplate:columnMeasures"),
      dataIndex: "measureCount",
      key: "measureCount",
      sorter: true,
    },
    {
      title: t("riskProfileTemplate:columnIndicators"),
      dataIndex: "indicatorCount",
      key: "indicatorCount",
      sorter: true,
    },
    {
      title: t("riskProfileTemplate:columnPendingReview"),
      dataIndex: "pendingReviewCount",
      key: "pendingReviewCount",
      sorter: true,
      render: (n: number) =>
        n > 0 ? <Badge count={n} /> : <span className="muted">—</span>,
    },
    {
      title: t("riskProfileTemplate:columnLastSaved"),
      dataIndex: "lastSavedTime",
      key: "lastSavedTime",
      sorter: true,
      render: (time: number, record: any) =>
        time ? (
          <span>
            {new Date(Number(time)).toLocaleDateString()}
            {record.lastSavedBy ? ` · ${record.lastSavedBy}` : ""}
          </span>
        ) : (
          <span className="muted">—</span>
        ),
    },
    {
      title: "",
      key: "actions",
      width: 6,
      align: "right" as const,
      render: (_: any, record: any) => (
        <Popover placement="bottomRight" content={actionMenu(record)} trigger="click">
          <EllipsisOutlined
            rotate={90}
            style={{ fontWeight: 600, fontSize: "1rem", cursor: "pointer" }}
          />
        </Popover>
      ),
    },
  ];

  const fetchData = useCallback(
    async (page: number, size: number, field: string, order: "ASC" | "DESC") => {
      setLoading(true);
      try {
        const response = await post(API_PATHS.RPT_QUERY, {
          page,
          size,
          sort: { key: field, order },
        });
        if (response?.data) {
          setData(response.data);
          setTotalRecords(response.response?.data?.total ?? response.data.length);
        }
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
    },
    [post, t]
  );

  // Also the source of the "sectors without a template yet" footer: one template per
  // sector, so available and taken together partition the sector vocabulary.
  const fetchSectors = useCallback(async () => {
    try {
      const response = await get(API_PATHS.RPT_SECTORS_AVAILABLE);
      setAvailableSectors(response?.data?.available ?? []);
    } catch {
      setAvailableSectors([]);
    }
  }, [get]);

  useEffect(() => {
    fetchData(currentPage, pageSize, sortField, sortOrder);
  }, [currentPage, pageSize, sortField, sortOrder, fetchData]);

  useEffect(() => {
    fetchSectors();
  }, [fetchSectors]);

  // Clearing the sort (antd's third click) drops back to sector order rather than leaving
  // the list unordered.
  const handleTableChange = (sorter: any) => {
    const nextField =
      sorter?.order === "ascend" || sorter?.order === "descend"
        ? sorter.field ?? sorter.columnKey
        : "sector";
    const nextOrder: "ASC" | "DESC" =
      sorter?.order === "descend" ? "DESC" : "ASC";

    // antd fires onChange for pagination too, so only jump back to page 1 when the
    // ordering itself changed - otherwise paging forward would bounce back.
    if (nextField !== sortField || nextOrder !== sortOrder) {
      setSortField(nextField);
      setSortOrder(nextOrder);
      setCurrentPage(1);
    }
  };

  const createTemplate = async () => {
    if (!chosenSector) return;
    setCreating(true);
    try {
      const response = await post(API_PATHS.RPT_CREATE, {
        sector: chosenSector,
      });
      setCreateOpen(false);
      setChosenSector(undefined);
      // Straight into the V1 draft editor: there is nothing to look at on the list for a
      // template that has no content yet.
      openTemplate(response?.data?.templateId);
    } catch (error) {
      const serverMsg = (error as any)?.message;
      message.error(
        typeof serverMsg === "string" && serverMsg
          ? serverMsg
          : t("riskProfileTemplate:saveFailed")
      );
    } finally {
      setCreating(false);
    }
  };

  return (
    <RequireDnaAccess>
      <div className="risk-profile-template-container">
        <div className="title-bar">
          <TimedPageInfoTitle
            title={t("riskProfileTemplate:riskProfileTemplates")}
            description={t("riskProfileTemplate:riskProfileTemplatesDescription")}
            infoButtonLabel={t("riskProfileTemplate:showRiskProfileDescription")}
          />
        </div>
        <div className="content-card">
          <Row justify="space-between" align="middle" style={{ marginBottom: 16 }}>
            <Col>
              {canManage && (
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  disabled={availableSectors.length === 0}
                  onClick={() => setCreateOpen(true)}
                >
                  {t("riskProfileTemplate:createTemplate")}
                </Button>
              )}
            </Col>
          </Row>
          <Table
            dataSource={data}
            columns={columns}
            className="common-table-class"
            rowKey="templateId"
            scroll={{ x: "max-content" }}
            loading={loading}
            pagination={{
              current: currentPage,
              pageSize,
              total: totalRecords,
              onChange: (page, size) => {
                setCurrentPage(page);
                setPageSize(size || 10);
              },
            }}
            onChange={(_pagination, _filters, sorter) => handleTableChange(sorter)}
          />
          {availableSectors.length > 0 && (
            <div className="sectors-without-template">
              {t("riskProfileTemplate:sectorsWithoutTemplate", {
                sectors: availableSectors.join(", "),
              })}
            </div>
          )}
        </div>

        <Modal
          open={createOpen}
          title={t("riskProfileTemplate:createTemplateTitle")}
          okText={t("riskProfileTemplate:createTemplate")}
          confirmLoading={creating}
          okButtonProps={{ disabled: !chosenSector }}
          onOk={createTemplate}
          onCancel={() => {
            setCreateOpen(false);
            setChosenSector(undefined);
          }}
          destroyOnClose
        >
          <p className="modal-help">{t("riskProfileTemplate:createTemplateHelp")}</p>
          <Select
            style={{ width: "100%" }}
            placeholder={t("riskProfileTemplate:selectSector")}
            value={chosenSector}
            onChange={setChosenSector}
            options={availableSectors.map((s) => ({ label: s, value: s }))}
            notFoundContent={t("riskProfileTemplate:noSectorsLeft")}
          />
        </Modal>
      </div>
    </RequireDnaAccess>
  );
};

export default RiskProfileTemplateList;
