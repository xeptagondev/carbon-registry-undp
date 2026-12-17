import { ViewColumn, ViewEntity } from "typeorm";

// Backs the Risk Register list page: ONE row per project, carrying the newest register that
// project has filed plus the project's own name and certifier assignment.
//
// WHY A VIEW. The list is paginated, sortable by project name and risk count, and filtered by
// risk category and sector in one query. Resolving "the newest record of each project" in the
// service would mean either a per-row subquery (N+1, and unsortable by the columns that come
// out of it) or loading every record and reducing in memory. DISTINCT ON does it in the one
// statement QueryDto can also page and sort - the same call risk_profile_template_summary makes.
//
// NEWEST, NOT isLatest. isLatest marks the live revision WITHIN a cycle, so a project on cycle 3
// has three of them. The register's row is the newest thing the project submitted at all:
// highest cycle, then highest revision inside it. Returned and superseded records are included
// deliberately - a rejected submission is still the last safeguards data on file, and hiding it
// would show the project as having none.
//
// LEFT JOIN on the project, not INNER: a record whose project row has been removed still has to
// appear, with a null name, rather than vanish from the registry's portfolio view.
//
// "independentCertifiers" is carried through so the feed can scope a certifier to the projects
// it is assigned to. That assignment lives on the project, not on the record - the record holds
// the DEVELOPER's companyId - which is why it has to be joined in here rather than filtered on
// the record's own columns.
@ViewEntity({
  expression: `
    SELECT DISTINCT ON (r."projectRefId")
      r."projectRefId",
      p."title" AS "projectName",
      r."companyId",
      p."independentCertifiers",
      r."sector",
      r."recordId",
      r."versionLabel",
      r."cycleNumber",
      r."revisionNumber",
      r."sourceReportType",
      r."sourceDocumentRefId",
      r."derivedRiskCategory",
      r."overallRiskCategory",
      r."standardsApplied",
      r."riskCount",
      r."measureCount",
      r."indicatorCount",
      r."status",
      r."submittedBy",
      r."submittedTime",
      (SELECT COUNT(*) FROM "project_ses_record" v
        WHERE v."projectRefId" = r."projectRefId")::int AS "versionCount"
    FROM "project_ses_record" r
    LEFT JOIN "project_entity" p ON p."refId" = r."projectRefId"
    ORDER BY r."projectRefId", r."cycleNumber" DESC, r."revisionNumber" DESC
  `,
})
export class ProjectSesRegisterSummaryViewEntity {
  @ViewColumn()
  projectRefId: string;

  @ViewColumn()
  projectName: string;

  @ViewColumn()
  companyId: number;

  @ViewColumn()
  independentCertifiers: number[];

  @ViewColumn()
  sector: string;

  @ViewColumn()
  recordId: string;

  @ViewColumn()
  versionLabel: string;

  @ViewColumn()
  cycleNumber: number;

  @ViewColumn()
  revisionNumber: number;

  @ViewColumn()
  sourceReportType: string;

  @ViewColumn()
  sourceDocumentRefId: number;

  // What the risks actually rolled up to. Null where no risk was rated, which the list shows
  // as "Not rated" rather than falling back to Low.
  @ViewColumn()
  derivedRiskCategory: string;

  // What the PDD screening (or the developer) said the project's category was, kept beside the
  // derived one so the list can fall back to it and a reader can see where the two differ.
  @ViewColumn()
  overallRiskCategory: string;

  @ViewColumn()
  standardsApplied: string[];

  @ViewColumn()
  riskCount: number;

  @ViewColumn()
  measureCount: number;

  @ViewColumn()
  indicatorCount: number;

  @ViewColumn()
  status: string;

  @ViewColumn()
  submittedBy: string;

  @ViewColumn()
  submittedTime: number;

  // How many registers the project has filed in total, across every cycle and revision - what
  // the version dropdown on the Risk Profile will list.
  @ViewColumn()
  versionCount: number;
}
