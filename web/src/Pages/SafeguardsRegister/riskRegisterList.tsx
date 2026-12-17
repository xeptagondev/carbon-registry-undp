/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Checkbox, Col, Input, List, Popover, Row, Select, Table, Tag, Typography, message } from 'antd';
import { EllipsisOutlined, EyeOutlined } from '@ant-design/icons';

import { useConnection } from '../../Context/ConnectionContext/connectionContext';
import { RequireSafeguardsAccess } from '../../Components/Common/AccessControl/RequireDnaAccess';
import { TimedPageInfoTitle } from '../../Components/Common/TimedPageInfoTitle/TimedPageInfoTitle';
import { API_PATHS } from '../../Config/apiConfig';
import { ROUTES } from '../../Config/uiRoutingConfig';
import {
  OverallRiskCategory,
  OVERALL_RISK_CATEGORY_OPTIONS,
} from '../../Definitions/Enums/overallRiskCategory';
import { ProjectSectorEnum } from '../../Definitions/Enums/projectSector.enum';
import { CATEGORY_HEX, CATEGORY_TAG_COLOR } from './helper';
import './safeguardsRegister.scss';
import '../../Styles/common.table.scss';

// The Risk Register: one row per project, carrying the newest safeguards register that project
// has filed. Read from the summary view, so the page is one query - see
// project.ses.register.summary.view.entity.ts for why "newest per project" is resolved in SQL.
//
// What a row means depends on who is reading. The DNA sees the whole portfolio, a developer its
// own company's projects, a certifier the ones it is assigned to; none of that is decided here,
// the feed applies all three.
const RiskRegisterList = () => {
  const navigate = useNavigate();
  const { t } = useTranslation(['common', 'safeguardsRegister']);
  const { post } = useConnection();

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  // Server-side, so the chosen column has to be fed back into the query - the table only holds
  // one slice of the result.
  const [sortField, setSortField] = useState('submittedTime');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');

  // Every box ticked is the same filter as no box ticked, and that is the state the page opens
  // in: the register's job is to show the portfolio, not a subset of it.
  const allCategories = OVERALL_RISK_CATEGORY_OPTIONS.map((option) => option.value);
  const [categories, setCategories] = useState<OverallRiskCategory[]>(allCategories);
  // Two pieces of state, not one: `searchText` is what is in the box this keystroke, `search`
  // is what the server has been asked for. Without the split the list would re-query on every
  // character typed.
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [sector, setSector] = useState<string | undefined>();

  const openProfile = (projectRefId: string) =>
    navigate(`/safeguards/riskRegister/${encodeURIComponent(projectRefId)}`);

  // A row is a project, so clicking it opens that project - the same page the Project Details
  // list opens. The register itself stays one menu click away (View Risk Profile).
  const openProject = (projectRefId: string) =>
    navigate(ROUTES.PROGRAMME_DETAILS_BY_ID(projectRefId));

  // The three-dot row menu, as Popover + List with the global `.action-menu` styling - the same
  // interaction as the Risk Profile Template list and User management.
  const actionMenu = (record: any) => (
    <List
      className="action-menu"
      size="small"
      dataSource={[
        {
          text: t('safeguardsRegister:viewRiskProfile'),
          icon: <EyeOutlined />,
          click: () => openProfile(record.projectRefId),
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

  const columns = [
    {
      title: t('safeguardsRegister:columnProjectName'),
      dataIndex: 'projectName',
      key: 'projectName',
      sorter: true,
      // Names are the one column read as text rather than scanned as a value, and a long one
      // centred in its cell has no common left edge to scan down. The table's global style
      // centres every header and cell with !important, so the override is a class on the
      // column - see .project-name-column in the stylesheet - not an inline align.
      className: 'project-name-column',
      align: 'left' as const,
      render: (name: string, record: any) => name ?? record.projectRefId,
    },
    {
      title: t('safeguardsRegister:columnSector'),
      dataIndex: 'sector',
      key: 'sector',
      sorter: true,
    },
    {
      title: t('safeguardsRegister:columnLatestVersion'),
      dataIndex: 'versionLabel',
      key: 'versionLabel',
      sorter: true,
    },
    {
      title: t('safeguardsRegister:columnOverallRiskCategory'),
      dataIndex: 'derivedRiskCategory',
      key: 'derivedRiskCategory',
      sorter: true,
      // The derived category is what the period's risks actually rolled up to; the screened one
      // is the fallback where no risk was rated. Null is "Not rated", deliberately not Low.
      render: (derived: string, record: any) => {
        const category = derived ?? record.overallRiskCategory;
        return category ? (
          <Tag color={CATEGORY_TAG_COLOR[category]}>
            {t(`safeguardsRegister:riskCategory.${String(category).toLowerCase()}`)}
          </Tag>
        ) : (
          <span className="muted">{t('safeguardsRegister:notRated')}</span>
        );
      },
    },
    {
      title: t('safeguardsRegister:columnNoOfRisks'),
      dataIndex: 'riskCount',
      key: 'riskCount',
      sorter: true,
    },
    {
      title: '',
      key: 'actions',
      width: 6,
      align: 'right' as const,
      render: (_: any, record: any) => (
        // React synthetic events bubble through portals, so a click inside the popover's menu
        // would otherwise reach the row and navigate to the project as well as opening the
        // profile. Stopped here, at the wrapper that contains both the icon and the portal.
        <span onClick={(e) => e.stopPropagation()}>
          <Popover placement="bottomRight" content={actionMenu(record)} trigger="click">
            <EllipsisOutlined
              rotate={90}
              style={{ fontWeight: 600, fontSize: '1rem', cursor: 'pointer' }}
            />
          </Popover>
        </span>
      ),
    },
  ];

  const fetchData = useCallback(
    async (
      page: number,
      size: number,
      field: string,
      order: 'ASC' | 'DESC',
      chosenCategories: OverallRiskCategory[],
      searchText: string,
      chosenSector?: string
    ) => {
      setLoading(true);
      try {
        const response = await post(API_PATHS.SES_REGISTER_QUERY, {
          page,
          size,
          sort: { key: field, order },
          // Omitted when every box is ticked: the backend reads an absent filter as "all", and
          // sending the full set would only make the SQL longer.
          ...(chosenCategories.length && chosenCategories.length < allCategories.length
            ? { categories: chosenCategories }
            : {}),
          ...(searchText ? { search: searchText } : {}),
          ...(chosenSector ? { sector: chosenSector } : {}),
        });
        if (response?.data) {
          setData(response.data);
          setTotalRecords(response.response?.data?.total ?? response.data.length);
        }
      } catch (error) {
        const serverMsg = (error as any)?.message;
        message.error(
          typeof serverMsg === 'string' && serverMsg
            ? serverMsg
            : t('safeguardsRegister:loadFailed')
        );
      } finally {
        setLoading(false);
      }
    },
    // allCategories is rebuilt every render but never changes - it is the enum.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [post, t]
  );

  useEffect(() => {
    fetchData(currentPage, pageSize, sortField, sortOrder, categories, search, sector);
  }, [currentPage, pageSize, sortField, sortOrder, categories, search, sector, fetchData]);

  // The list filters as you type, after a pause. Enter and the magnifier still work - they
  // simply arrive at the same place sooner - and clearing the box restores the list, which is
  // the case a search-on-submit-only box gets wrong: antd's clear button fires onChange, never
  // onSearch, so the filter would otherwise stay applied with an empty box.
  useEffect(() => {
    const trimmed = searchText.trim();
    if (trimmed === search) return;

    const timer = setTimeout(() => {
      setSearch(trimmed);
      setCurrentPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchText, search]);

  // Clearing the sort (antd's third click) drops back to newest-first rather than leaving the
  // list unordered.
  const handleTableChange = (sorter: any) => {
    const nextField =
      sorter?.order === 'ascend' || sorter?.order === 'descend'
        ? sorter.field ?? sorter.columnKey
        : 'submittedTime';
    const nextOrder: 'ASC' | 'DESC' = sorter?.order === 'ascend' ? 'ASC' : 'DESC';

    // antd fires onChange for pagination too, so only jump back to page 1 when the ordering
    // itself changed - otherwise paging forward would bounce back.
    if (nextField !== sortField || nextOrder !== sortOrder) {
      setSortField(nextField);
      setSortOrder(nextOrder);
      setCurrentPage(1);
    }
  };

  const toggleCategory = (value: OverallRiskCategory, checked: boolean) => {
    setCategories((current) =>
      checked ? [...current, value] : current.filter((item) => item !== value)
    );
    setCurrentPage(1);
  };

  const toggleAll = (checked: boolean) => {
    setCategories(checked ? allCategories : []);
    setCurrentPage(1);
  };

  return (
    <RequireSafeguardsAccess>
      <div className="safeguards-register-container">
        <div className="title-bar">
          <TimedPageInfoTitle
            title={t('safeguardsRegister:riskRegister')}
            description={t('safeguardsRegister:riskRegisterDescription')}
            infoButtonLabel={t('safeguardsRegister:showRiskRegisterDescription')}
          />
        </div>
        <div className="content-card">
          <Row justify="space-between" align="middle" gutter={[16, 16]} className="filter-bar">
            <Col>
              <Checkbox
                checked={categories.length === allCategories.length}
                indeterminate={categories.length > 0 && categories.length < allCategories.length}
                onChange={(e) => toggleAll(e.target.checked)}
              >
                {t('safeguardsRegister:filterAll')}
              </Checkbox>
              {OVERALL_RISK_CATEGORY_OPTIONS.map((option) => (
                <Checkbox
                  key={option.value}
                  className="category-checkbox"
                  // Each box ticks in its own category's colour, the same one the pill in the
                  // Overall Risk Category column uses - so the filter reads as the thing it
                  // filters rather than as four identical blue boxes. Passed as a custom
                  // property because the colour is per row, and the stylesheet cannot know it.
                  style={
                    {
                      '--category-color': CATEGORY_HEX[option.value],
                    } as React.CSSProperties
                  }
                  checked={categories.includes(option.value)}
                  onChange={(e) => toggleCategory(option.value, e.target.checked)}
                >
                  {t(`safeguardsRegister:${option.labelKey}`)}
                </Checkbox>
              ))}
            </Col>
            <Col>
              <Row gutter={[12, 12]}>
                <Col>
                  <Input.Search
                    allowClear
                    style={{ width: 260 }}
                    placeholder={t('safeguardsRegister:searchByProjectName')}
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    // Enter or the magnifier: skip the debounce rather than wait it out.
                    onSearch={(value) => {
                      setSearch(value.trim());
                      setCurrentPage(1);
                    }}
                  />
                </Col>
                <Col>
                  <Select
                    allowClear
                    style={{ width: 200 }}
                    placeholder={t('safeguardsRegister:filterBySector')}
                    value={sector}
                    onChange={(value) => {
                      setSector(value);
                      setCurrentPage(1);
                    }}
                    options={Object.values(ProjectSectorEnum).map((value) => ({
                      label: value,
                      value,
                    }))}
                  />
                </Col>
              </Row>
            </Col>
          </Row>
          <Table
            dataSource={data}
            columns={columns}
            className="common-table-class"
            rowKey="projectRefId"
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
            onRow={(record) => ({
              onClick: () => openProject(record.projectRefId),
              style: { cursor: 'pointer' },
            })}
          />
        </div>
      </div>
    </RequireSafeguardsAccess>
  );
};

export default RiskRegisterList;
