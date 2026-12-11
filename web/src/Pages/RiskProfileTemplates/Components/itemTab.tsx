/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Button,
  Col,
  Input,
  List,
  Popover,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  EllipsisOutlined,
  PlusOutlined,
  UndoOutlined,
} from "@ant-design/icons";

import { useConnection } from "../../../Context/ConnectionContext/connectionContext";
import { API_PATHS } from "../../../Config/apiConfig";
import {
  RiskIndicatorUnit,
  RiskProfileItemStatus,
  SES_STANDARD_LABELS,
} from "../../../Definitions/Enums/riskProfileTemplate";
import {
  RiskProfileItemKind,
} from "../../../Definitions/Enums/riskProfileTemplate";
import { RiskProfileOptions } from "../Interfaces/riskProfileTemplate.interface";
import AddEditItemDialog from "../Dialogs/addEditItem";
import ArchiveItemDialog from "../Dialogs/archiveItem";

interface ItemTabProps {
  kind: RiskProfileItemKind;
  versionId?: string;
  templateId?: string;
  // The template's sector. Shown on the Activities tab; one template per sector, so it is
  // a property of the template rather than of the row.
  sector?: string;
  // True only when the version in view is the open draft. Everything else is a read.
  editable: boolean;
  options: RiskProfileOptions | null;
  // Bumped by the editor after any item changes, on any tab. A link is written from the
  // risk dialog but shows as a column on two other tabs, so a tab cannot refetch on its
  // own mutations alone - it has to refetch on everyone's.
  refreshToken: number;
  onChanged: () => Promise<void> | void;
}

// One tab for all four item kinds. They differ only in which columns they show and which
// dialog fields they need, so the query, paging, archive flow and row menu are shared.
const ItemTab = ({
  kind,
  versionId,
  templateId,
  sector,
  editable,
  options,
  refreshToken,
  onChanged,
}: ItemTabProps) => {
  const { t } = useTranslation(["common", "riskProfileTemplate"]);
  const { post, put } = useConnection();

  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  // `searchText` is what is in the box; `search` is what has been asked of the server.
  // The two are kept apart so typing does not fire a request per keystroke.
  const [search, setSearch] = useState("");
  const [searchText, setSearchText] = useState("");
  const debounceTimeout = useRef<NodeJS.Timeout | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  // Sorting is server-side, as paging is: sorting the ten rows in hand would reorder the
  // page rather than the version, which reads as a bug the moment there is a page two.
  const [sortField, setSortField] = useState<string>();
  const [sortOrder, setSortOrder] = useState<string>();

  // Indicators take a unit, which is a column on the row. Indicators and measures both
  // take a risk, and measures an activity as well; those two are links rather than
  // columns, and the server resolves them - see linkedRiskCode and linkedActivityCode
  // on the query DTO.
  const [unitFilter, setUnitFilter] = useState<string>();
  const [riskFilter, setRiskFilter] = useState<string>();
  const [activityFilter, setActivityFilter] = useState<string>();
  const [sesFilter, setSesFilter] = useState<string>();

  const [editing, setEditing] = useState<any | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [archiving, setArchiving] = useState<any | null>(null);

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

  const fetchRows = useCallback(async () => {
    // Read so the dependency is honest to eslint as well as to React: it is the token
    // CHANGING that must refetch, not its value, which is never used.
    void refreshToken;
    if (!versionId) {
      setRows([]);
      setTotal(0);
      return;
    }
    setLoading(true);

    // The search spans the text fields, ORed: the description, and an activity's name
    // as well - an activity is listed by its name, and the other three kinds have none.
    // Not the code: it is the one field a reader can already scan down the column.
    //
    // keyOperation LOWER makes the match case-insensitive: the backend renders it as
    // LOWER(col) like LOWER('%term%'). Postgres LIKE is case-sensitive, so without it
    // "farm" finds nothing in a description that starts with "Farm".
    const like = (key: string) => ({
      key,
      operation: "like",
      keyOperation: "LOWER",
      value: `%${search}%`,
    });
    const filterOr = search
      ? (kind === "activity" ? ["name", "description"] : ["description"]).map(like)
      : [];

    // The filters narrow what the search found, so they are ANDed. The backend combines
    // the two as (filterAnd) and (filterOr).
    const filterAnd: any[] = [];
    // Exact match, not LIKE: the units are a closed list, and two of them are "%" and
    // "#", which a LIKE would read as wildcards.
    if (kind === "indicator" && unitFilter) {
      filterAnd.push({ key: "unit", operation: "=", value: unitFilter });
    }

    try {
      const response = await post(API_PATHS.RPT_ITEM_QUERY(kind), {
        page,
        size,
        versionId,
        includeArchived,
        // No sort means the server's own order: sortOrder, then codeSeq. The backend
        // refuses a key that is not one of its sortable columns.
        ...(sortField && sortOrder
          ? { sort: { key: sortField, order: sortOrder } }
          : {}),
        // Server-side, so the search and the filters span the whole version rather
        // than the page in hand.
        ...(filterOr.length ? { filterOr } : {}),
        ...(filterAnd.length ? { filterAnd } : {}),
        // Neither is a filter on the row: the risk an indicator is suggested for or a
        // measure is attached to lives in a link table, and a measure reaches an
        // activity only through those risks. The server turns both into an EXISTS.
        ...((kind === "indicator" || kind === "measure") && riskFilter
          ? { linkedRiskCode: riskFilter }
          : {}),
        ...((kind === "measure" || kind === "risk") && activityFilter
          ? { linkedActivityCode: activityFilter }
          : {}),
        ...(kind === "risk" && sesFilter ? { sesStandard: sesFilter } : {}),
      });
      setRows(response?.data ?? []);
      setTotal(response?.response?.data?.total ?? response?.data?.length ?? 0);
    } catch (error) {
      fail(error, "loadFailed");
    } finally {
      setLoading(false);
    }
  }, [
    versionId,
    kind,
    page,
    size,
    includeArchived,
    search,
    sortField,
    sortOrder,
    unitFilter,
    riskFilter,
    activityFilter,
    sesFilter,
    refreshToken,
    post,
    fail,
  ]);

  useEffect(() => {
    fetchRows();
  }, [fetchRows]);

  // Search runs once typing pauses, the same 500ms debounce the project list uses, so a
  // long description is not queried letter by letter. Back to page one with it: the
  // result set is a different one, and page 3 of it rarely exists.
  useEffect(() => {
    if (debounceTimeout.current) clearTimeout(debounceTimeout.current);
    debounceTimeout.current = setTimeout(() => {
      setSearch(searchText);
      setPage(1);
    }, 500);
    return () => {
      if (debounceTimeout.current) clearTimeout(debounceTimeout.current);
    };
  }, [searchText]);

  // Version changes reset the page: page 3 of V8 is rarely page 3 of V7. The sort goes
  // with it - the tabs do not share columns, so a sort key from one is meaningless on
  // the next and the server would reject it.
  useEffect(() => {
    setPage(1);
    setSortField(undefined);
    setSortOrder(undefined);
    setUnitFilter(undefined);
    setRiskFilter(undefined);
    setActivityFilter(undefined);
    setSesFilter(undefined);
  }, [versionId, kind]);

  const unarchive = async (row: any) => {
    try {
      await put(API_PATHS.RPT_ITEM_UNARCHIVE, { id: row.id, kind });
      message.success(t("riskProfileTemplate:saved"));
      await onChanged();
    } catch (error) {
      fail(error, "saveFailed");
    }
  };

  // The three-dot row menu, as Popover + List with the global `.action-menu` styling -
  // the same interaction as User and Company management. This codebase does not use antd
  // Dropdown/Menu for row actions; see userManagementComponent.tsx.
  //
  // The icon colours come from `.action-menu`'s own `.anticon-edit` / `.anticon-delete`
  // rules, so Archive reads as destructive without a hard-coded hex here.
  const rowMenu = (row: any) => {
    const actions: { text: string; icon: JSX.Element; click: () => void }[] = [];
    if (editable) {
      if (row.status === RiskProfileItemStatus.ARCHIVED) {
        actions.push({
          text: t("riskProfileTemplate:unarchive"),
          icon: <UndoOutlined />,
          click: () => unarchive(row),
        });
      } else {
        actions.push({
          text: t("riskProfileTemplate:edit"),
          icon: <EditOutlined />,
          click: () => {
            setEditing(row);
            setDialogOpen(true);
          },
        });
        actions.push({
          text: t("riskProfileTemplate:archive"),
          icon: <DeleteOutlined />,
          click: () => setArchiving(row),
        });
      }
    }
    if (actions.length === 0) return null;

    return (
      <Popover
        placement="bottomRight"
        trigger="click"
        content={
          <List
            className="action-menu"
            size="small"
            dataSource={actions}
            renderItem={(action) => (
              <List.Item onClick={action.click}>
                <Typography.Text className="action-icon">{action.icon}</Typography.Text>
                <span>{action.text}</span>
              </List.Item>
            )}
          />
        }
      >
        <EllipsisOutlined
          rotate={90}
          style={{ fontWeight: 600, fontSize: "1rem", cursor: "pointer" }}
        />
      </Popover>
    );
  };

  // The Activities tab names its two shared columns for what they hold rather than for
  // the generic shape they share with the other three tabs.
  const CODE_TITLE: Partial<Record<RiskProfileItemKind, string>> = {
    activity: t("riskProfileTemplate:columnActivityId"),
  };
  const DESCRIPTION_TITLE: Partial<Record<RiskProfileItemKind, string>> = {
    activity: t("riskProfileTemplate:columnActivity"),
  };

  // Activities are listed by name, with the description behind a tooltip so the detail
  // stays reachable without a second column; the other kinds have only a description.
  const descriptionColumn = {
    title: DESCRIPTION_TITLE[kind] ?? t("riskProfileTemplate:description"),
    dataIndex: kind === "activity" ? "name" : "description",
    key: kind === "activity" ? "name" : "description",
    sorter: true,
    render: (text: string, row: any) => (
      <Space>
        {kind === "activity" ? (
          <Tooltip title={row.description}>
            <span>{text}</span>
          </Tooltip>
        ) : (
          <span>{text}</span>
        )}
        {row.status === RiskProfileItemStatus.ARCHIVED && (
          <Tooltip title={row.archiveReason}>
            <Tag className="archived-tag">{t("riskProfileTemplate:archived")}</Tag>
          </Tooltip>
        )}
      </Space>
    ),
  };

  const codeColumn = {
    title: CODE_TITLE[kind] ?? t("riskProfileTemplate:code"),
    dataIndex: "code",
    // Sorted by codeSeq, the numeric part, or A10 would come before A2. The key is what
    // is sent as the sort column, so it names the column the server orders by.
    key: "codeSeq",
    sorter: true,
    width: 120,
    render: (code: string) => <Tag>{code}</Tag>,
  };

  // The tooltip body for a list of linked codes: one code and description per line,
  // read from the options payload the editor already holds. Falls back to the bare code
  // for an item archived since it was linked - options carry active items only, but an
  // existing link to an archived item survives.
  const codeSummary = (
    codes: string[],
    from: "risks" | "indicators" | "measures"
  ) => (
    <>
      {codes.map((code) => {
        const match = (options?.[from] ?? []).find((i) => i.code === code);
        return (
          <div key={code}>{match ? `${code} · ${match.description}` : code}</div>
        );
      })}
    </>
  );

  // Both ends of the risk/indicator link render the same way: the codes inline, the
  // descriptions on hover.
  const SEARCH_LABEL_KEY: Record<RiskProfileItemKind, string> = {
    activity: "columnActivity",
    risk: "risk",
    measure: "measure",
    indicator: "indicator",
  };

  const linkedCodesColumn = (
    titleKey: string,
    dataIndex: "indicatorCodes" | "riskCodes" | "measureCodes",
    lookup: "risks" | "indicators" | "measures"
  ) => ({
    title: t(`riskProfileTemplate:${titleKey}`),
    dataIndex,
    key: dataIndex,
    render: (codes: string[]) =>
      codes?.length ? (
        <Tooltip title={codeSummary(codes, lookup)}>
          <span>{codes.join(", ")}</span>
        </Tooltip>
      ) : (
        <span className="muted">—</span>
      ),
  });

  // A risk can carry several measures and several indicators, and their codes together
  // crowd out the description, which is the column people actually read. The count is
  // what the list needs; the codes and their text stay one hover away.
  const linkedCountColumn = (
    titleKey: string,
    dataIndex: "indicatorCodes" | "measureCodes",
    lookup: "indicators" | "measures"
  ) => ({
    title: t(`riskProfileTemplate:${titleKey}`),
    dataIndex,
    key: `${dataIndex}Count`,
    width: 150,
    align: "center" as const,
    render: (codes: string[]) =>
      codes?.length ? (
        <Tooltip title={codeSummary(codes, lookup)}>
          <span>{codes.length}</span>
        </Tooltip>
      ) : (
        <span className="muted">0</span>
      ),
  });

  const perKindColumns: Record<string, any[]> = {
    activity: [
      {
        // One template per sector, so this is constant down the column. It is here
        // because the tab is read on its own as "the activities of the X sector", and the
        // sector is the thing that makes an activity list mean anything.
        title: t("riskProfileTemplate:columnSector"),
        key: "sector",
        width: 160,
        render: () => sector ?? <span className="muted">—</span>,
      },
      {
        title: t("riskProfileTemplate:columnRiskCount"),
        key: "riskCount",
        width: 120,
        // Derived, so the server counts it and sorts by it: counting here instead would
        // only ever see the page in hand, and the options payload it used to be read from
        // is capped. Active risks only - an archived risk no longer counts against its
        // activity, which is the condition the publish preview warns about.
        sorter: true,
        render: (_: any, row: any) => {
          const count = row.riskCount ?? 0;
          return count > 0 ? (
            count
          ) : (
            <Tooltip title={t("riskProfileTemplate:noRisksHint")}>
              <span className="muted">0</span>
            </Tooltip>
          );
        },
      },
    ],
    risk: [
      {
        title: t("riskProfileTemplate:activity"),
        dataIndex: "activityCode",
        key: "activityCode",
        sorter: true,
        width: 110,
        render: (code: string) => <Tag color="blue">{code}</Tag>,
      },
      {
        title: t("riskProfileTemplate:sesStandards"),
        dataIndex: "sesStandards",
        key: "sesStandards",
        render: (standards: string[]) => (
          <>
            {(standards ?? []).map((s) => (
              <Tag key={s}>{SES_STANDARD_LABELS[s as keyof typeof SES_STANDARD_LABELS] ?? s}</Tag>
            ))}
          </>
        ),
      },
      linkedCountColumn("columnMeasureCount", "measureCodes", "measures"),
      linkedCountColumn("columnIndicatorCount", "indicatorCodes", "indicators"),
    ],
    measure: [linkedCodesColumn("linkedRisks", "riskCodes", "risks")],
    indicator: [
      {
        title: t("riskProfileTemplate:columnType"),
        dataIndex: "type",
        key: "type",
        sorter: true,
        width: 110,
        // Short forms here, not the radio-button labels (which spell out the bands) -
        // a column tag has no room for "Progressive (fail / needs work / pass)".
        render: (type: string) => (
          <Tag>
            {type === "progressive"
              ? t("riskProfileTemplate:indicatorTypeProgressiveShort")
              : t("riskProfileTemplate:indicatorTypePassFail")}
          </Tag>
        ),
      },
      {
        title: t("riskProfileTemplate:unit"),
        dataIndex: "unit",
        key: "unit",
        width: 90,
      },
      {
        title: t("riskProfileTemplate:target"),
        dataIndex: "target",
        key: "target",
        width: 160,
        render: (target: string) => target || <span className="muted">—</span>,
      },
      {
        title: t("riskProfileTemplate:meansOfVerification"),
        dataIndex: "meansOfVerification",
        key: "meansOfVerification",
        // Plain text, not tags: an indicator commonly carries six or more means of
        // verification, and that many pills wrap into a block that dominates the row.
        render: (values: string[]) =>
          values?.length ? (
            <span>{values.join(", ")}</span>
          ) : (
            <span className="muted">—</span>
          ),
        },
      linkedCodesColumn("suggestedFor", "riskCodes", "risks"),
    ],
  };

  const columns = [
    codeColumn,
    descriptionColumn,
    ...(perKindColumns[kind] ?? []),
    {
      title: "",
      key: "actions",
      width: 6,
      align: "right" as const,
      render: (_: any, row: any) => rowMenu(row),
    },
  ];

  return (
    <div className="item-tab">
      <Row justify="space-between" align="middle" style={{ marginBottom: 16 }}>
        <Col>
          <Space>
            <Input.Search
              allowClear
              value={searchText}
              placeholder={t("riskProfileTemplate:searchBy", {
                what: t(`riskProfileTemplate:${SEARCH_LABEL_KEY[kind]}`),
              })}
              style={{ width: 260 }}
              onChange={(e) => setSearchText(e.target.value)}
              // Enter or the button skips the wait rather than adding a second request:
              // the debounce is cleared first, so only this one goes out.
              onSearch={(value) => {
                if (debounceTimeout.current) clearTimeout(debounceTimeout.current);
                setSearch(value);
                setPage(1);
              }}
            />
            {/* Beside the search rather than in the column headers: these narrow the
                same list the search does, and a filter nobody can see is a filter
                people forget is on. Which ones appear depends on the tab - a measure
                has no unit, an indicator reaches no activity. */}
            {kind === "indicator" && (
              <Select
                allowClear
                value={unitFilter}
                placeholder={t("riskProfileTemplate:filterByUnit")}
                style={{ width: 180 }}
                onChange={(value) => {
                  setUnitFilter(value ?? undefined);
                  setPage(1);
                }}
                options={Object.values(RiskIndicatorUnit).map((unit) => ({
                  label: unit,
                  value: unit,
                }))}
              />
            )}
            {(kind === "measure" || kind === "risk") && (
              <Select
                allowClear
                showSearch
                value={activityFilter}
                placeholder={t("riskProfileTemplate:filterByActivity")}
                style={{ width: 220 }}
                optionFilterProp="label"
                onChange={(value) => {
                  setActivityFilter(value ?? undefined);
                  setPage(1);
                }}
                // An activity is listed by its name, so that is what names it here too.
                options={(options?.activities ?? []).map((activity) => ({
                  label: `${activity.code} · ${activity.name ?? activity.description}`,
                  value: activity.code,
                }))}
              />
            )}
            {kind === "risk" && (
              <Select
                allowClear
                showSearch
                value={sesFilter}
                placeholder={t("riskProfileTemplate:filterBySesStandard")}
                style={{ width: 260 }}
                // Fifteen standards with long names: typed into, and matched on the
                // label, because nobody searches for the enum value.
                optionFilterProp="label"
                onChange={(value) => {
                  setSesFilter(value ?? undefined);
                  setPage(1);
                }}
                // The whole SES list, not just the standards in use: an empty result
                // tells the author that nothing in this version covers that standard,
                // which is the gap they are usually looking for.
                options={Object.entries(SES_STANDARD_LABELS).map(([value, label]) => ({
                  label,
                  value,
                }))}
              />
            )}
            {(kind === "indicator" || kind === "measure") && (
              <Select
                allowClear
                showSearch
                value={riskFilter}
                placeholder={t("riskProfileTemplate:filterByRisk")}
                style={{ width: 220 }}
                // A mature template carries dozens of risks, so the list is typed into
                // rather than scrolled. Matching the label matches the code and the
                // wording both, which is how people remember a risk.
                optionFilterProp="label"
                onChange={(value) => {
                  setRiskFilter(value ?? undefined);
                  setPage(1);
                }}
                // The options payload holds the version's active risks - what can be
                // linked, so also the right set to filter by.
                options={(options?.risks ?? []).map((risk) => ({
                  label: `${risk.code} · ${risk.description}`,
                  value: risk.code,
                }))}
              />
            )}
            <Space size={4}>
              <Switch
                size="small"
                checked={includeArchived}
                onChange={(checked) => {
                  setIncludeArchived(checked);
                  setPage(1);
                }}
              />
              <span className="muted">{t("riskProfileTemplate:showArchived")}</span>
            </Space>
          </Space>
        </Col>
        <Col>
          {editable && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
            >
              {t(
                `riskProfileTemplate:add${
                  kind.charAt(0).toUpperCase() + kind.slice(1)
                }`
              )}
            </Button>
          )}
        </Col>
      </Row>

      <Table
        dataSource={rows}
        columns={columns}
        className="common-table-class"
        rowKey="id"
        loading={loading}
        rowClassName={(row) =>
          row.status === RiskProfileItemStatus.ARCHIVED ? "row-archived" : ""
        }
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
          // A different ordering is a different page one.
          setPage(1);
        }}
      />

      <AddEditItemDialog
        open={dialogOpen}
        kind={kind}
        templateId={templateId}
        item={editing}
        options={options}
        onCancel={() => {
          setDialogOpen(false);
          setEditing(null);
        }}
        onSaved={async () => {
          setDialogOpen(false);
          setEditing(null);
          await onChanged();
        }}
      />

      <ArchiveItemDialog
        item={archiving}
        kind={kind}
        onCancel={() => setArchiving(null)}
        onArchived={async () => {
          setArchiving(null);
          await onChanged();
        }}
      />
    </div>
  );
};

export default ItemTab;
