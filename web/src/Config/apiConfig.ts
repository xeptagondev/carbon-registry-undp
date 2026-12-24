export const API_PATHS = {
  //AUTH
  LOGIN: "national/auth/login",
  FORGOT_PW: "national/auth/forgotPassword",
  RESET_PW: (requestId: string) =>
    `national/auth/resetPassword?requestId=${requestId}`,
  REFRESH_ACCESS_TOKEN: "national/auth/login/refresh",
  //USER
  USER_PROFILE: "national/user/profile",
  USER_DETAILS: "national/user/query",
  ADD_USER: "national/user/add",
  REGISTER_USER: "national/user/register",
  UPDATE_USER: "national/user/update",
  DELETE_USER: (userId: string) => `national/user/delete?userId=${userId}`,
  RESET_PASSWORD_USER: "national/user/resetPassword",
  USER_PROFILE_DETAILS: "national/user/profile",
  DOWNLOAD_USER_DATA: "national/user/download",
  //PROJECT
  PROJECT_CREATE: "national/projectManagement/create",
  GET_PROJECT: "national/projectManagement/query",
  PROJECT_NAME_IDS: "national/projectManagement/queryNameIds",
  PROJECT_BY_ID: "national/programmeSl/getProjectById",
  ALL_PROJECTS: "national/programme/query",
  ADD_PROJECT_DOC: "national/programme/addDocument",
  PROJECT_DOC_ACTION: "national/programme/docAction",
  NEW_PROJECT: "national/programme/create",
  PROJECT_DOWNLOAD: "national/programme/download",
  PROGRAMME_BY_ID: "national/projectManagement/getProjectById", //Change this to project later
  PROJECT_HISTORY_BY_ID: (programmeId: string) =>
    `national/programme/getHistory?programmeId=${programmeId}`,
  PROJECT_BY_STATUS: "stats/programme/queryProgrammesByStatus",
  PROJECT_BY_CATEGORY: "stats/programme/queryProgrammesByCategory",
  PROJECT_ACTION: (action: string) => `programme/${action}`,
  // CREDITS
  CREDIT_BALANCE_QUERY: "national/creditTransactionsManagement/queryBalance",
  CREDIT_BALANCE_BY_PROJECT_QUERY:
    "national/creditTransactionsManagement/queryBalanceByProject",
  CREDIT_BALANCE_PROJECT_NAMES:
    "national/creditTransactionsManagement/queryBalanceProjectNames",
  CREDIT_BALANCE_BY_ORGANIZATION_QUERY:
    "national/creditTransactionsManagement/queryBalanceByOrganization",
  CREDIT_TRANSFERS_QUERY:
    "national/creditTransactionsManagement/queryTransfers",
  CREDIT_RETIREMENT_QUERY:
    "national/creditTransactionsManagement/queryRetirements",
  TRANSFER_ORGANIZATIONS: "national/organisation/getOrganizations",
  CB_RETIRE_COINTRY_QUERY: "national/organisation/countries",
  CREDIT_RETIREMENT_REQUEST:
    "national/creditTransactionsManagement/retireRequest",
  CREDIT_RETIREMENT_PERFROM:
    "national/creditTransactionsManagement/performRetireAction",
  CREDIT_TRANSFER_REQUEST: "national/creditTransactionsManagement/transfer",
  CREDIT_EXPLORER_QUERY: "national/creditTransactionsManagement/queryExplorer",
  CREDIT_BLOCK_HISTORY: "national/creditTransactionsManagement/creditBlockHistory",
  CREDIT_ISSUANCES_QUERY: "national/creditTransactionsManagement/queryIssuances",
  ORG_CREDIT_BLOCKS: "national/creditTransactionsManagement/orgCreditBlocks",
  ITMO_AUTH_QUERY:
    "national/creditTransactionsManagement/queryItmoAuthorizations",
  ITMO_AUTH_REQUEST: "national/creditTransactionsManagement/itmoAuthRequest",
  ITMO_AUTH_PERFORM:
    "national/creditTransactionsManagement/performItmoAuthAction",
  // CAD TRUST
  CADTRUST_SYNC_PROJECT_OVERVIEW: (refId: string) =>
    `national/cadtrustSync/project/overview?refId=${encodeURIComponent(refId)}`,
  CADTRUST_SYNC_CREDIT_OVERVIEW: (creditBlockId: string) =>
    `national/cadtrustSync/credit/overview?creditBlockId=${encodeURIComponent(
      creditBlockId
    )}`,
  CADTRUST_SYNC_PROJECT_STATUSES: "national/cadtrustSync/project/statuses",
  CADTRUST_SYNC_CREDIT_STATUSES: "national/cadtrustSync/credit/statuses",
  //LOCATION
  PROVINCES: "national/location/province",
  DISTRICTS: "national/location/district",
  CITIES: "national/location/city",
  POSTALCODE: "national/location/postalCode",
  DIVISIONS: "national/location/division",
  COUNTRIES: "national/organisation/countries",
  //DOC-VERSIONS
  LAST_DOC_VERSION: "national/programmeSl/getDocLastVersion",
  LAST_DOC_VERSIONS: "national/programmeSl/getDocVersions",
  DOC_BY_VERSION: "national/programmeSl/getDocByVersion",
  CREATE_COST_COTATION: "national/programmeSl/createCostQuotation",
  //ORGANIZATION
  COUNTRY_LIST: "national/organisation/countries",
  REGIONS: "national/organisation/regions",
  ORGANIZATION_BY_TYPE: "national/organisation/byType",
  ORGANIZATION_DETAILS: "national/organisation/query",
  UPDATE_ORGANIZATION: "national/organisation/update",
  ORGANIZATION_NAMES: "national/organisation/queryNames",
  ORGANIZATION_NAME_IDS: "national/organisation/queryNameIds",
  DOWNLOAD_ORGANIZATION_DATA: "national/organisation/download",
  ORGANIZATION_PROFILE_DETAILS: (companyId: string) =>
    `national/organisation/profile?id=${companyId}`,
  ORG_CHANGE_STATUS: "national/organisation/changeStatus",
  ORG_APPROVE: (companyId: string) =>
    `national/organisation/approve?id=${companyId}`,
  ORG_REJECT: (companyId: string) =>
    `national/organisation/reject?id=${companyId}`,
  ORG_SUSPEND: (companyId: string) =>
    `national/organisation/suspend?id=${companyId}`, // suspend
  ORG_REACTIVATE: (companyId: string) =>
    `national/organisation/activate?id=${companyId}`, // reactive
  //CARBON_NEUTRAL
  ISSURE_CARBON_NEUTRAL_CERTIFICATE:
    "national/programmeSl/issueCarbonNeutralCertificate",
  CARBON_NEUTRAL_CERTIFICATES:
    "national/programmeSl/getCarbonNeutralCertificates",
  REQUEST_CARBON_NEUTRAL_CERTIFICATE:
    "national/programmeSl/requestCarbonNeutralCertificate",
  //INVESTMENT
  INVESTMENT_LIST: "national/programme/investmentQuery",
  ADD_PROJECT_INVESTMENT: "national/programme/addInvestment",
  ADD_ORGANIZATION_INVESTMENT: "national/organisation/addInvestment",
  DOWNLOAD_PROJECT_INVESTMENT_DATA: "national/programme/investments/download",
  //VERIFICATION
  VERIFICATION_DOC_VERSIONS: "national/programmeSl/getVerificationDocVersions",
  VERIFICATION_DOC_BY_VERSION:
    "national/programmeSl/getVerificationDocByVersion",
  VERIFICATION_DOC_LAST_VERSION:
    "national/programmeSl/getVerificationDocLastVersion",
  VERIFY_VERIFICATION_REPORT: "national/verification/verifyVerificationReport",
  CREATE_VERIFICATION_REPORT: "national/verification/createVerificationReport",
  VERIFICATION_HISTORY_BY_ID: (programmeId: string) =>
    `national/verification?programmeId=${programmeId}`,
  //MONITORING
  VERIFY_MONITORING_REPORT: "national/verification/verifyMonitoringReport",
  CREATE_MONITORING_REPORT: "national/verification/createMonitoringReport",
  //NDC
  NDC_ACTION: "national/programme/addNDCAction",
  NDC_ACTION_HISTORY: "national/programme/queryNdcActions",
  NDC_ACTIONS_DOWNLOAD: "national/programme/queryNdcActions/download",
  //NOTIFICATION
  REJECT_NOTIFICATION_FORM: "national/programmeSl/inf/reject",
  APPROVE_NOTIFICATION_FORM: "national/programmeSl/inf/approve",
  //PROPOSAL
  REJECT_PROPOSAL: "national/programmeSl/proposal/reject",
  APPROVE_PROPOSAL: "national/programmeSl/proposal/approve",
  CREATE_PROJECT_PROPOSAL: "national/programmeSl/createProjectProposal",
  //CMA
  REJECT_CMA: "national/programmeSl/cma/reject",
  APPROVE_CMA: "national/programmeSl/cma/approve",
  CMA_CREATION: "national/programmeSl/createCMA",
  //DOCUMENT
  ADD_DOCUMENT: "national/documentManagement/add",
  QUERY_DOCUMENT: "national/documentManagement/query",
  APPROVE_DOCUMENT: (id: string) => `document/approve?id=${id}`,
  REJECT_DOCUMENT: (id: string) => `document/reject?id=${id}`,
  VERIFY_DOCUMENT: `national/documentManagement/verify`,
  //TRANSFER
  TRANSFER_ACTION: "national/programme/",
  TRANSFER_ON_FREEZE: "Settings/update",
  PROJECT_TRANSFERS: "programme/transferQuery",
  TRANSFER_DOWNLOAD: "programme/transfers/download",
  CREDIT_RETIRE_TRANSFER_ACTION: "retire/create",
  PROGRAM_TRANSFERS: "retire/query",
  CANCEL_TRANSFER_REQUEST: "retire/status",
  TRANSFER_BY_PROJECT_ID: (programmeId: string) =>
    `programme/transfersByProgrammeId?programmeId=${programmeId}`,
  PROJECT_HISTORY_LOGS: (id: string) =>
    `national/projectManagement/logs?refId=${id}`,
  // TRANSFER_FORZEN_STATUS: (isTransferFrozen:string) => `Settings/query?id=${isTransferFrozen}`
  TRANSACTION_RECORDS_WITHOUT_TIME_RANGE: "stats/national-accounting/query",
  //DASHBOARD
  GET_ALL_DATA_COUNTS: "national/analytics/all",
  GET_PENDING_ACTIONS: "national/analytics/getPendingActions",
  GET_PROJECTS_DATA: "national/analytics/getProjectsData",
  GET_PROJECT_SUMMARY: "national/analytics/getProjectSummary",
  // Optional-module flags for this deployment (e.g. safeguardsEnabled). Public endpoint.
  SYSTEM_FEATURES: "national/Settings/features",
  GET_SES_RISK_SUMMARY: "national/analytics/getSesRiskSummary",
  GET_SES_RISK_BY_PROJECT: "national/analytics/getSesRiskByProject",
  GET_PROJECT_STATUS_SUMMARY: "national/analytics/getProjectStatusSummary",
  GET_PROJECTS_BY_STATUS_DETAIL: "national/analytics/getProjectsByStatusDetail",
  GET_PROJECT_COUNT_BY_SECTOR: "national/analytics/getProjectCountBySector",
  GET_PROJECT_COUNT_BY_SECTORAL_SCOPE: "national/analytics/getProjectCountBySectorScope",
  GET_CREDIT_SUMMARY: "national/analytics/getCreditSummary",
  GET_CREDIT_SUMMARY_BY_DATE: "national/analytics/creditsSummaryByDate",
  //UNUSED APIS
  ALL_PROGRAMS_AGG_CHART_STATS: "stats/programme/agg",
  TOTAL_PROGRAM_COUNT: "stats/programme/totalSLProjects",
  TOTAL_ISSUED_CREDITS: "stats/programme/totalIssuedCredits",
  TOTAL_CREDITS: "stats/national-accounting/total",
  CREDITS_BY_STATUS: "stats/programme/queryCreditsByStatus",
  CREDITS_BY_DATE: "stats/programme/queryCreditsByDate",
  CREDITS_BY_PURPOSE: "stats/programme/queryCreditsByPurpose",
  COUNTRY_CREDIT_RECORDS: "stats/national-accounting/query-by-country",
  TOTAL_RETIERED_CREDITS: "stats/programme/totalRetiredCredits",
  RETIREMENTS_BY_DATE: "stats/programme/queryRetirementsByDate",
  //SIGN
  SIGNS_UPDATE: "Settings/signs/update",
  CEO_SIGN: (ceoSign: string) => `Settings/query?id=${ceoSign}`,
  CHAIRMAN_SIGN: (chairmanSign: string) => `Settings/query?id=${chairmanSign}`,
  PREVIEW_CERTIFICATE: (type: string) => `Settings/certificates?type=${type}`,
  //VALIDATION
  CREATE_VALIDATION_AGGREMENT: "national/programmeSl/createValidationAgreement",
  CREATE_VALIIDATION_REPORT: "national/programmeSL/validation/create",
  REJECT_VALIDATION: "national/programmeSl/validation/reject",
  APPROVE_VALIDATION: "national/programmeSl/validation/approve",
  POPUP_ACTION: (endpoint: string) => `national/programme/${endpoint}`,
  // AEF V2 (@app/aef-v2):
  AEF_V2_QUERY: `national/aefV2/query`,
  AEF_V2_VALIDATE: `national/aefV2/validate`,
  AEF_V2_SUBMIT: `national/aefV2/submit`,
  AEF_V2_DOWNLOAD: `national/aefV2/download`,
  AEF_V2_CONFIG: `national/aefV2/config`,
  // SAFEGUARD (SES) - Risk Profile Template (step 1).
  // Item routes take the kind as a path segment: activity | risk | measure | indicator.
  RPT_QUERY: "national/riskProfileTemplate/query",
  RPT_GET: (templateId: string, versionId?: string) =>
    `national/riskProfileTemplate/get?templateId=${templateId}` +
    (versionId ? `&versionId=${versionId}` : ""),
  RPT_SECTORS_AVAILABLE: "national/riskProfileTemplate/sectors/available",
  RPT_CREATE: "national/riskProfileTemplate/create",
  RPT_VERSIONS: (templateId: string) =>
    `national/riskProfileTemplate/version/query?templateId=${templateId}`,
  RPT_CREATE_DRAFT: "national/riskProfileTemplate/version/createDraft",
  RPT_PUBLISH_PREVIEW: (templateId: string, versionId?: string) =>
    `national/riskProfileTemplate/version/publishPreview?templateId=${templateId}` +
    (versionId ? `&versionId=${versionId}` : ""),
  RPT_PUBLISH: "national/riskProfileTemplate/version/publish",
  RPT_DISCARD_DRAFT: "national/riskProfileTemplate/version/discardDraft",
  RPT_RELEASE_NOTE: "national/riskProfileTemplate/version/releaseNote",
  RPT_ITEM_QUERY: (kind: string) =>
    `national/riskProfileTemplate/item/${kind}/query`,
  RPT_ITEM_GET: (kind: string, id: string) =>
    `national/riskProfileTemplate/item/${kind}/get?id=${id}`,
  RPT_ITEM_OPTIONS: (versionId: string) =>
    `national/riskProfileTemplate/item/options?versionId=${versionId}`,
  RPT_ITEM_CREATE: (kind: string) => `national/riskProfileTemplate/${kind}/create`,
  RPT_ITEM_UPDATE: (kind: string) => `national/riskProfileTemplate/${kind}/update`,
  RPT_ITEM_ARCHIVE: "national/riskProfileTemplate/item/archive",
  RPT_ITEM_UNARCHIVE: "national/riskProfileTemplate/item/unarchive",
  RPT_INDICATOR_ORDER: "national/riskProfileTemplate/risk/indicatorOrder",
  RPT_REVIEW_QUERY: "national/riskProfileReviewQueue/query",
  RPT_REVIEW_GET: (entryId: string) =>
    `national/riskProfileReviewQueue/get?entryId=${entryId}`,
  RPT_REVIEW_PENDING_COUNT: (templateId?: string) =>
    `national/riskProfileReviewQueue/pendingCount` +
    (templateId ? `?templateId=${templateId}` : ""),
  RPT_REVIEW_ADD: "national/riskProfileReviewQueue/addToDraft",
  RPT_REVIEW_REJECT: "national/riskProfileReviewQueue/reject",
  // The ACTIVE version of one sector's template, with the risk-to-measure and
  // risk-to-indicator links a project's register needs to suggest items per risk. Distinct from
  // RPT_ITEM_OPTIONS, which returns the four lists flat for the registry's own editor.
  RPT_ACTIVE_PROFILE: (sector: string) =>
    `national/riskProfileTemplate/activeProfile?sector=${encodeURIComponent(sector)}`,
  // SAFEGUARD (SES) - the project-side risk register (step 2). Read-only: a register is only
  // ever written as part of submitting a Monitoring or Verification Report.
  PROJECT_SES_RECORD: (sourceDocumentRefId: string | number) =>
    `national/projectSafeguards/record?sourceDocumentRefId=${sourceDocumentRefId}`,
  // Resolves the register an activity's CURRENT monitoring cycle carries, without naming a
  // document. Used to reopen a Verification Report's safeguards step: navigation state - which
  // document it reviews - does not survive a refresh or a direct link, but the activityId on
  // the verification document itself does.
  PROJECT_SES_BY_ACTIVITY: (activityId: string | number) =>
    `national/projectSafeguards/forActivity?activityId=${activityId}`,
  PROJECT_SES_LATEST: (projectRefId: string, cycleNumber?: number) =>
    `national/projectSafeguards/latest?projectRefId=${encodeURIComponent(projectRefId)}` +
    (cycleNumber === undefined ? "" : `&cycleNumber=${cycleNumber}`),
  // SAFEGUARD (SES) - the Risk Register and the versioned Risk Profile behind it (step 3).
  // One row per project over the register summary view; then every version that project has
  // filed; then one named version, expanded.
  SES_REGISTER_QUERY: "national/projectSafeguards/register/query",
  SES_REGISTER_VERSIONS: (projectRefId: string) =>
    `national/projectSafeguards/versions?projectRefId=${encodeURIComponent(projectRefId)}`,
  // By recordId, not by document or cycle: the version dropdown offers superseded revisions,
  // which PROJECT_SES_RECORD and PROJECT_SES_LATEST cannot reach.
  SES_REGISTER_RECORD_BY_ID: (recordId: string) =>
    `national/projectSafeguards/recordById?recordId=${encodeURIComponent(recordId)}`,
  // COOPERATIVE APPROACH
  CA_HOST_PARTY: "national/cooperativeApproach/hostParty",
  AEF_HOST_PARTY: `national/cooperativeApproach/hostParty`
};
