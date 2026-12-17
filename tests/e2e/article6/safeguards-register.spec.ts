import { test, expect } from "./support/fixtures";
import { createApiClient } from "./support/api-client";
import {
  actionDocument,
  getCompanyId,
  queryOperationalDb,
  safeguardsPayload,
  seedAuthorisedProjectDirect,
  seedPublishedRiskProfile,
  submitMonitoringReport,
  submitVerificationReport,
  uniqueSuffix,
  type SeededRiskProfile,
} from "./support/factories";

/**
 * Project-side safeguards risk register (project_ses_*), the consumer half
 * of the risk profile template library.
 *
 * What the suite drives, end to end against a live stack:
 *   - the PD files a monitoring report carrying a safeguards register, and
 *     the relational projection lands with the right row counts, the right
 *     version label and a bare storage key;
 *   - a Custom measure reaches the review queue exactly once;
 *   - the IC reviews it on the verification report and its per-indicator
 *     ratings are stored against real indicatorIds;
 *   - the version ladder (V1.0 -> reject -> V1.1 -> approve -> V2.0);
 *   - the legacy paths: no profile for the sector, zero risks, and a
 *     verification report over a monitoring report that has no register.
 *
 * Reads go through psql rather than the API in most assertions because the
 * register's own read endpoints are themselves under test — asserting the
 * projection through the thing that projects it would pass even if both
 * were wrong in the same direction.
 *
 * Needs the stack up under podman-compose (the SQL helpers shell out to
 * `podman exec db psql`; E2E_DB_CONTAINER overrides the container name).
 */

function recordRow(projectRefId: string): string[][] {
  return queryOperationalDb(
    `SELECT "recordId", "versionLabel", "cycleNumber", "revisionNumber",
            "isLatest", status, "riskCount", "measureCount", "indicatorCount",
            "derivedRiskCategory", "riskCategorySource", "profileAvailable",
            COALESCE("supersedesRecordId"::text, '')
       FROM project_ses_record
      WHERE "projectRefId" = '${projectRefId}'
      ORDER BY "cycleNumber", "revisionNumber";`
  ).map((line) => line.split("|"));
}

test.describe("Safeguards risk register", () => {
  // Serial: a sector holds exactly one risk profile template, so two workers
  // publishing a draft for Agriculture at once would race on the same row.
  test.describe.configure({ mode: "serial" });

  let profile: SeededRiskProfile;
  let pdCompanyId: number;
  let icCompanyId: number;

  // beforeEach, not beforeAll: apiDna / apiPd / apiIc are test-scoped fixtures and
  // Playwright will not hand those to a beforeAll hook. The guard keeps the profile
  // seed to one publish per worker.
  test.beforeEach(async ({ apiDna, apiPd, apiIc }) => {
    if (profile) return;
    pdCompanyId = await getCompanyId(apiPd);
    icCompanyId = await getCompanyId(apiIc);
    profile = await seedPublishedRiskProfile(apiDna, "Agriculture");
  });

  test("the active profile a project loads carries its risks' measure and indicator links", async ({
    apiPd,
  }) => {
    // getOptions() returns flat lists with no links, which is why the form
    // needs this endpoint instead: without the links it cannot tell which
    // measures and indicators to suggest under a chosen risk.
    const res = await apiPd.get(
      "national/riskProfileTemplate/activeProfile?sector=Agriculture"
    );
    expect(res.ok()).toBe(true);
    const raw = await apiPd.json<any>(res);
    const body = raw?.data ?? raw;

    expect(body.profileAvailable).toBe(true);
    const risk = (body.risks ?? []).find(
      (r: any) => r.code === profile.riskCode
    );
    expect(risk, "seeded risk is in the active profile").toBeTruthy();
    expect(risk.measureCodes).toContain(profile.measureCode);
    expect(risk.indicatorCodes).toContain(profile.indicatorCode);
  });

  test("a monitoring report with safeguards projects the register as V1.0", async ({
    apiPd,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    const customMeasureText = `Custom measure ${uniqueSuffix()}`;

    const { refId } = await submitMonitoringReport(
      apiPd,
      projectRefId,
      safeguardsPayload(profile, { customMeasureText })
    );
    expect(refId).toBeGreaterThan(0);

    const rows = recordRow(projectRefId);
    expect(rows).toHaveLength(1);
    const [
      recordId,
      versionLabel,
      cycleNumber,
      revisionNumber,
      isLatest,
      status,
      riskCount,
      measureCount,
      indicatorCount,
      derivedRiskCategory,
      riskCategorySource,
      profileAvailable,
      supersedes,
    ] = rows[0];

    expect(versionLabel).toBe("V1.0");
    expect(cycleNumber).toBe("1");
    expect(revisionNumber).toBe("0");
    expect(isLatest).toBe("t");
    expect(status).toBe("Submitted");
    expect(riskCount).toBe("1");
    expect(measureCount).toBe("2");
    expect(indicatorCount).toBe("1");
    // Impact 4 x probability 3 is Substantial on the matrix, and that is the
    // only risk, so the record's derived category follows it.
    expect(derivedRiskCategory).toBe("Substantial");
    expect(riskCategorySource).toBe("Pdd");
    expect(profileAvailable).toBe("t");
    expect(supersedes).toBe("");

    // The child rows, and the snapshot the register must keep even after the
    // template version that produced it is superseded.
    const risks = queryOperationalDb(
      `SELECT origin, "profileRiskCode", significance, "suggestedSignificance", statement
         FROM project_ses_risk WHERE "recordId" = '${recordId}';`
    ).map((l) => l.split("|"));
    expect(risks).toHaveLength(1);
    expect(risks[0][0]).toBe("Profile");
    expect(risks[0][1]).toBe(profile.riskCode);
    expect(risks[0][2]).toBe("Substantial");
    expect(risks[0][3]).toBe("Substantial");
    expect(risks[0][4].length).toBeGreaterThan(0);

    const measures = queryOperationalDb(
      `SELECT origin, COALESCE("profileMeasureCode", ''), text
         FROM project_ses_measure WHERE "recordId" = '${recordId}' ORDER BY seq;`
    ).map((l) => l.split("|"));
    expect(measures).toHaveLength(2);
    expect(measures.map((m) => m[0]).sort()).toEqual(["Custom", "Profile"]);
    expect(measures.some((m) => m[2] === customMeasureText)).toBe(true);

    const indicators = queryOperationalDb(
      `SELECT "profileIndicatorCode", unit, "valueThisPeriod",
              COALESCE("valueNumeric"::text, ''), "selfRating", criteria::text
         FROM project_ses_indicator WHERE "recordId" = '${recordId}';`
    ).map((l) => l.split("|"));
    expect(indicators).toHaveLength(1);
    expect(indicators[0][0]).toBe(profile.indicatorCode);
    expect(indicators[0][1]).toBe("%");
    expect(indicators[0][2]).toContain("22%");
    // "22% (164 of 738 farmers geolocated)" is free text; the numeric shadow
    // is what the register charts, so it has to be parsed out at write time.
    expect(indicators[0][3]).toBe("22");
    expect(indicators[0][4]).toBe("NeedsWork");
    expect(indicators[0][5]).toContain("80% or above");
  });

  test("evidence is stored as a bare storage key or an external URL, never a resolved URL", async ({
    apiPd,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    await submitMonitoringReport(apiPd, projectRefId, safeguardsPayload(profile));

    const evidence = queryOperationalDb(
      `SELECT COALESCE(e."storageKey", ''), COALESCE(e."externalUrl", ''),
              e."ownerScope", e.visibility
         FROM project_ses_evidence e
         JOIN project_ses_record r ON r."recordId" = e."recordId"
        WHERE r."projectRefId" = '${projectRefId}';`
    ).map((l) => l.split("|"));

    expect(evidence.length).toBeGreaterThan(0);
    for (const [storageKey, externalUrl, ownerScope, visibility] of evidence) {
      // A stored key is a key — file-url.interceptor resolves it to a URL on
      // the way out. A key that already reads as a URL means the inbound
      // toStorageKey() call was skipped and every later getUrl() double-wraps.
      expect(storageKey.startsWith("http")).toBe(false);
      expect(ownerScope).toBe("Indicator");
      expect(visibility).toBe("Authorized");
      expect(storageKey.length > 0 || externalUrl.length > 0).toBe(true);
    }
  });

  test("a Custom measure reaches the review queue exactly once", async ({
    apiPd,
    apiDna,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    const customMeasureText = `Queue probe ${uniqueSuffix()}`;
    await submitMonitoringReport(
      apiPd,
      projectRefId,
      safeguardsPayload(profile, { customMeasureText })
    );

    const queued = queryOperationalDb(
      `SELECT status, "itemType", "reportType"
         FROM risk_profile_review_queue_entry
        WHERE "submittedText" = '${customMeasureText.replace(/'/g, "''")}';`
    ).map((l) => l.split("|"));
    expect(queued).toHaveLength(1);
    expect(queued[0][0]).toBe("Pending");
    expect(queued[0][1]).toBe("Measure");
    expect(queued[0][2]).toBe("MonitoringReport");

    // And the DNA curator can see it on the review queue tab.
    const res = await apiDna.post(
      "national/riskProfileReviewQueue/query",
      { filterAnd: [{ key: "submittedText", operation: "=", value: customMeasureText }] }
    );
    if (res.ok()) {
      const raw = await apiDna.json<any>(res);
      const rows: any[] = raw?.data ?? raw?.rows ?? [];
      expect(rows.length).toBeGreaterThan(0);
    }
  });

  test("the version ladder: V1.0 -> reject -> V1.1 -> approve -> V2.0", async ({
    apiPd,
    apiIc,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });

    // V1.0
    const first = await submitMonitoringReport(
      apiPd,
      projectRefId,
      safeguardsPayload(profile)
    );
    expect(recordRow(projectRefId).map((r) => r[1])).toEqual(["V1.0"]);

    // Rejected — the record follows the document, or the register keeps
    // charting a returned report's risks as live data.
    await actionDocument(apiIc, first.refId, "IC_REJECTED");
    let rows = recordRow(projectRefId);
    expect(rows[0][5]).toBe("Returned");
    expect(rows[0][4]).toBe("t");

    // V1.1, superseding V1.0 inside the same cycle.
    const second = await submitMonitoringReport(
      apiPd,
      projectRefId,
      safeguardsPayload(profile)
    );
    rows = recordRow(projectRefId);
    expect(rows.map((r) => r[1])).toEqual(["V1.0", "V1.1"]);
    expect(rows[0][4]).toBe("f");
    expect(rows[0][5]).toBe("Superseded");
    expect(rows[1][4]).toBe("t");
    expect(rows[1][12]).toBe(rows[0][0]); // supersedesRecordId -> V1.0
    expect(rows.filter((r) => r[4] === "t")).toHaveLength(1);

    // Approved, then verified, which closes the cycle.
    await actionDocument(apiIc, second.refId, "IC_APPROVED");
    rows = recordRow(projectRefId);
    expect(rows[1][5]).toBe("Accepted");
    expect(rows[1][1]).toBe("V1.1"); // the label does not move on approval

    const verification = await submitVerificationReport(apiIc, projectRefId, {
      remarks: "Reviewed",
    });
    await actionDocument(apiIc, verification.refId, "IC_APPROVED");

    // V2.0 — a new cycle, so no supersedes link across it.
    await submitMonitoringReport(apiPd, projectRefId, safeguardsPayload(profile));
    rows = recordRow(projectRefId);
    expect(rows.map((r) => r[1])).toEqual(["V1.0", "V1.1", "V2.0"]);
    expect(rows[2][2]).toBe("2");
    expect(rows[2][3]).toBe("0");
    expect(rows[2][12]).toBe("");
    // One current revision per cycle, both cycles.
    expect(rows.filter((r) => r[4] === "t")).toHaveLength(2);
  });

  test("the IC's per-indicator ratings attach to real indicatorIds", async ({
    apiPd,
    apiIc,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    const monitoring = await submitMonitoringReport(
      apiPd,
      projectRefId,
      safeguardsPayload(profile)
    );
    await actionDocument(apiIc, monitoring.refId, "IC_APPROVED");

    // What the verification step opens: the developer's register, read-only.
    const recordRes = await apiIc.get(
      `national/projectSafeguards/record?sourceDocumentRefId=${monitoring.refId}`
    );
    expect(recordRes.ok()).toBe(true);
    const recordRaw = await apiIc.json<any>(recordRes);
    const record = recordRaw?.data ?? recordRaw;
    expect(record).toBeTruthy();
    expect(record.versionLabel).toBe("V1.0");
    const indicatorId = record.risks?.[0]?.indicators?.[0]?.indicatorId;
    expect(indicatorId, "register came back with a real indicatorId").toBeTruthy();

    await submitVerificationReport(apiIc, projectRefId, {
      remarks: "One indicator needs further work",
      assessments: [
        { scope: "Indicator", targetId: indicatorId, rating: "NeedsWork", comment: "Short of target" },
      ],
    });

    const assessments = queryOperationalDb(
      `SELECT a.scope, COALESCE(a."targetId"::text, ''), COALESCE(a.rating, ''),
              a.comment, a."sourceReportType", a."sourceDocumentVersion"
         FROM project_ses_assessment a
         JOIN project_ses_record r ON r."recordId" = a."recordId"
        WHERE r."projectRefId" = '${projectRefId}'
        ORDER BY a.scope;`
    ).map((l) => l.split("|"));

    // One Indicator-scope rating plus the one Record-scope Remarks row.
    expect(assessments).toHaveLength(2);
    const indicatorRow = assessments.find((a) => a[0] === "Indicator")!;
    expect(indicatorRow[1]).toBe(indicatorId);
    expect(indicatorRow[2]).toBe("NeedsWork");
    expect(indicatorRow[4]).toBe("VerificationReport");
    const recordScope = assessments.find((a) => a[0] === "Record")!;
    expect(recordScope[1]).toBe("");
    expect(recordScope[2]).toBe("");
    expect(recordScope[3]).toContain("needs further work");
  });

  test("a resubmitted verification report keeps the earlier version's ratings", async ({
    apiPd,
    apiIc,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    const monitoring = await submitMonitoringReport(
      apiPd,
      projectRefId,
      safeguardsPayload(profile)
    );
    await actionDocument(apiIc, monitoring.refId, "IC_APPROVED");

    const recordRes = await apiIc.get(
      `national/projectSafeguards/record?sourceDocumentRefId=${monitoring.refId}`
    );
    const recordRaw = await apiIc.json<any>(recordRes);
    const indicatorId = (recordRaw?.data ?? recordRaw).risks[0].indicators[0]
      .indicatorId;

    const first = await submitVerificationReport(apiIc, projectRefId, {
      remarks: "First pass",
      assessments: [
        { scope: "Indicator", targetId: indicatorId, rating: "Fail" },
      ],
    });
    await actionDocument(apiIc, first.refId, "IC_REJECTED");

    await submitVerificationReport(apiIc, projectRefId, {
      remarks: "Second pass",
      assessments: [
        { scope: "Indicator", targetId: indicatorId, rating: "Pass" },
      ],
    });

    // This is why the rating is a row keyed by the verification document's
    // version and not a column on the indicator: version 1's Fail survives.
    const ratings = queryOperationalDb(
      `SELECT a.rating, a."sourceDocumentVersion"
         FROM project_ses_assessment a
         JOIN project_ses_record r ON r."recordId" = a."recordId"
        WHERE r."projectRefId" = '${projectRefId}' AND a.scope = 'Indicator'
        ORDER BY a."sourceDocumentVersion";`
    ).map((l) => l.split("|"));
    expect(ratings).toHaveLength(2);
    expect(ratings[0][0]).toBe("Fail");
    expect(ratings[1][0]).toBe("Pass");
    expect(ratings[0][1]).not.toBe(ratings[1][1]);
  });

  test("a sector with no published profile still projects, with every item Custom", async ({
    apiPd,
  }) => {
    // Waste has no seeded template in this suite, so the step falls back to
    // "no template to load — create your own" and free text.
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
      sector: "WASTE",
    });
    await submitMonitoringReport(apiPd, projectRefId, {
      overallRiskCategory: "Low",
      riskCategorySource: "Developer",
      risks: [
        {
          origin: "Custom",
          activityText: "Composting pilot",
          statement: "Odour complaints from neighbouring households",
          sesStandards: ["S3"],
          impact: 2,
          probability: 2,
          significance: "Low",
          measures: [
            { origin: "Custom", text: "Weekly turning schedule", status: "Planned" },
          ],
          indicators: [
            {
              origin: "Custom",
              text: "Complaints received",
              unit: "#",
              valueThisPeriod: "3",
            },
          ],
        },
      ],
    });

    const rows = recordRow(projectRefId);
    expect(rows).toHaveLength(1);
    expect(rows[0][11]).toBe("f"); // profileAvailable
    expect(rows[0][10]).toBe("Developer"); // riskCategorySource
    expect(rows[0][6]).toBe("1");

    const origins = queryOperationalDb(
      `SELECT origin FROM project_ses_risk WHERE "recordId" = '${rows[0][0]}'
        UNION ALL
       SELECT origin FROM project_ses_measure WHERE "recordId" = '${rows[0][0]}'
        UNION ALL
       SELECT origin FROM project_ses_indicator WHERE "recordId" = '${rows[0][0]}';`
    );
    expect(origins).toHaveLength(3);
    expect(origins.every((o) => o === "Custom")).toBe(true);
  });

  test("a report with zero risks still writes a record, so the gap is visible", async ({
    apiPd,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    await submitMonitoringReport(apiPd, projectRefId, {
      overallRiskCategory: "Low",
      riskCategorySource: "Developer",
      risks: [],
    });

    const rows = recordRow(projectRefId);
    expect(rows).toHaveLength(1);
    expect(rows[0][6]).toBe("0"); // riskCount
    expect(rows[0][7]).toBe("0");
    expect(rows[0][8]).toBe("0");
    expect(rows[0][1]).toBe("V1.0");
    // "collected and empty" is a record with zero risks; "not collected" is
    // no record at all. The register has to be able to tell them apart.
    expect(rows[0][5]).toBe("Submitted");
  });

  test("a monitoring report filed without safeguards projects nothing and is not an error", async ({
    apiPd,
    apiIc,
  }) => {
    // Every report submitted before this feature shipped. The IC must still
    // be able to verify it: neither stepper lets a user skip a step, so a
    // safeguards step that demanded data here would strand them short of
    // submit.
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    const monitoring = await submitMonitoringReport(apiPd, projectRefId);

    expect(recordRow(projectRefId)).toHaveLength(0);

    const recordRes = await apiIc.get(
      `national/projectSafeguards/record?sourceDocumentRefId=${monitoring.refId}`
    );
    // Null, not 404 — the step reads this as "not applicable" and lets the
    // certifier past.
    expect(recordRes.ok()).toBe(true);
    const raw = await apiIc.json<any>(recordRes);
    expect(raw?.data ?? raw).toBeFalsy();

    await actionDocument(apiIc, monitoring.refId, "IC_APPROVED");
    const verification = await submitVerificationReport(apiIc, projectRefId, {
      remarks: "No safeguards data recorded for this period",
    });
    expect(verification.refId).toBeGreaterThan(0);

    // applyVerification is a silent no-op: no record, so nothing to rate.
    const assessments = queryOperationalDb(
      `SELECT count(*) FROM project_ses_assessment a
         JOIN project_ses_record r ON r."recordId" = a."recordId"
        WHERE r."projectRefId" = '${projectRefId}';`
    );
    expect(assessments[0]).toBe("0");
  });

  // ---------------------------------------------------------------- the Risk Register pages
  //
  // Step 3's three reads: the portfolio feed behind the Risk Register list, the version list
  // behind the Risk Profile's dropdown, and the by-id read that paints one version. These go
  // through the API deliberately, unlike the projection assertions above - the feed IS a view
  // and a set of filters, so there is nothing underneath it to check it against.

  const registerRow = async (api: any, projectRefId: string) => {
    const res = await api.post("national/projectSafeguards/register/query", {
      page: 1,
      size: 100,
      search: projectRefId,
    });
    expect(res.ok()).toBe(true);
    const raw = await api.json<any>(res);
    return (raw?.data ?? []).find((row: any) => row.projectRefId === projectRefId);
  };

  test("the register feed carries one row per project: its newest version, not its first", async ({
    apiPd,
    apiDna,
    apiIc,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });

    const first = await submitMonitoringReport(apiPd, projectRefId, safeguardsPayload(profile));
    await actionDocument(apiIc, first.refId, "IC_REJECTED");
    await submitMonitoringReport(apiPd, projectRefId, safeguardsPayload(profile));

    const row = await registerRow(apiDna, projectRefId);
    expect(row, "the project is on the register").toBeTruthy();
    // V1.1, not V1.0 and not two rows: the feed is one row per project, carrying the newest
    // register it has filed - a correction included.
    expect(row.versionLabel).toBe("V1.1");
    expect(row.versionCount).toBe(2);
    expect(row.projectName).toContain(projectRefId);
    expect(row.riskCount).toBeGreaterThan(0);
  });

  test("the feed filters by category and sector, and refuses an unlisted sort key", async ({
    apiPd,
    apiDna,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    await submitMonitoringReport(apiPd, projectRefId, safeguardsPayload(profile));

    const row = await registerRow(apiDna, projectRefId);
    const category = row.derivedRiskCategory ?? row.overallRiskCategory;

    // The search matches the project's name OR its reference: the Project Name column falls
    // back to the reference where the project row is gone, so a name-only search would come
    // back empty for a row the user is reading the text of.
    const byName = await apiDna.post("national/projectSafeguards/register/query", {
      page: 1,
      size: 100,
      search: "Safeguards Test Project",
    });
    expect(
      ((await apiDna.json<any>(byName))?.data ?? []).map((r: any) => r.projectRefId)
    ).toContain(projectRefId);

    const matching = await apiDna.post("national/projectSafeguards/register/query", {
      page: 1,
      size: 100,
      search: projectRefId,
      categories: [category],
    });
    const matchingBody = await apiDna.json<any>(matching);
    expect((matchingBody?.data ?? []).map((r: any) => r.projectRefId)).toContain(projectRefId);

    // A category the project is not in excludes it rather than returning everything.
    const other = ["Low", "Moderate", "Substantial", "High"].filter((c) => c !== category);
    const excluded = await apiDna.post("national/projectSafeguards/register/query", {
      page: 1,
      size: 100,
      search: projectRefId,
      categories: other,
    });
    const excludedBody = await apiDna.json<any>(excluded);
    expect((excludedBody?.data ?? []).map((r: any) => r.projectRefId)).not.toContain(projectRefId);

    const wrongSector = await apiDna.post("national/projectSafeguards/register/query", {
      page: 1,
      size: 100,
      search: projectRefId,
      sector: "Waste",
    });
    const wrongSectorBody = await apiDna.json<any>(wrongSector);
    expect((wrongSectorBody?.data ?? []).map((r: any) => r.projectRefId)).not.toContain(
      projectRefId
    );

    // The sort key reaches ORDER BY, so an unlisted one is a 400 rather than an injection.
    const badSort = await apiDna.post("national/projectSafeguards/register/query", {
      page: 1,
      size: 10,
      sort: { key: "companyId; DROP TABLE project_ses_record", order: "ASC" },
    });
    expect(badSort.status()).toBe(400);
  });

  test("the feed scopes a developer to its own company and a certifier to its assignments", async ({
    apiPd,
    apiIc,
    apiDna,
  }) => {
    // Assigned to nobody: the certifier must not see it, while the DNA and the owning
    // developer both must.
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [],
    });
    await submitMonitoringReport(apiPd, projectRefId, safeguardsPayload(profile));

    expect(await registerRow(apiDna, projectRefId), "DNA sees the portfolio").toBeTruthy();
    expect(await registerRow(apiPd, projectRefId), "the owner sees its own").toBeTruthy();
    expect(
      await registerRow(apiIc, projectRefId),
      "an unassigned certifier does not"
    ).toBeFalsy();

    const assigned = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    await submitMonitoringReport(apiPd, assigned.projectRefId, safeguardsPayload(profile));
    expect(
      await registerRow(apiIc, assigned.projectRefId),
      "an assigned certifier does"
    ).toBeTruthy();
  });

  test("the version dropdown lists every revision, and each one reads back as submitted", async ({
    apiPd,
    apiIc,
    apiDna,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });

    const first = await submitMonitoringReport(apiPd, projectRefId, safeguardsPayload(profile));
    await actionDocument(apiIc, first.refId, "IC_REJECTED");
    const second = await submitMonitoringReport(apiPd, projectRefId, safeguardsPayload(profile));
    await actionDocument(apiIc, second.refId, "IC_APPROVED");

    const versionsRes = await apiDna.get(
      `national/projectSafeguards/versions?projectRefId=${encodeURIComponent(projectRefId)}`
    );
    expect(versionsRes.ok()).toBe(true);
    const versions = (await apiDna.json<any>(versionsRes))?.data ?? [];

    // Newest first, and the superseded revision is still there - it is the only surviving
    // account of what was first submitted.
    expect(versions.map((v: any) => v.versionLabel)).toEqual(["V1.1", "V1.0"]);
    expect(versions[0].isLatest).toBe(true);
    expect(versions[1].isLatest).toBe(false);
    expect(versions[1].status).toBe("Superseded");
    expect(versions[0].projectName).toContain(projectRefId);

    // The superseded version expands, which no other read can do: getLatest filters on
    // isLatest and the by-document read returns the newest record of that document.
    const supersededRes = await apiDna.get(
      `national/projectSafeguards/recordById?recordId=${versions[1].recordId}`
    );
    expect(supersededRes.ok()).toBe(true);
    const superseded = (await apiDna.json<any>(supersededRes))?.data;
    expect(superseded.versionLabel).toBe("V1.0");
    expect(superseded.risks.length).toBeGreaterThan(0);
    expect(superseded.risks[0].measures.length).toBeGreaterThan(0);
    expect(superseded.risks[0].indicators.length).toBeGreaterThan(0);
  });

  test("a version that never reached verification reads back with empty verdicts", async ({
    apiPd,
    apiIc,
    apiDna,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    const monitoring = await submitMonitoringReport(
      apiPd,
      projectRefId,
      safeguardsPayload(profile)
    );

    const before = (await apiDna.json<any>(
      await apiDna.get(
        `national/projectSafeguards/versions?projectRefId=${encodeURIComponent(projectRefId)}`
      )
    ))?.data;
    const pending = (await apiDna.json<any>(
      await apiDna.get(
        `national/projectSafeguards/recordById?recordId=${before[0].recordId}`
      )
    ))?.data;

    // Nothing from the certifier yet. Empty, not absent: the Risk Profile renders the same
    // fields either way and says "Suspended before verification" above them.
    expect(pending.remarks ?? null).toBeNull();
    expect(pending.risks.every((r: any) => !r.validatorSignificance)).toBe(true);
    expect(
      pending.risks.every((r: any) => (r.indicators ?? []).every((i: any) => !i.vvbRating))
    ).toBe(true);

    await actionDocument(apiIc, monitoring.refId, "IC_APPROVED");
    await submitVerificationReport(apiIc, projectRefId, {
      remarks: "Reviewed against the criteria bands",
    });

    const after = (await apiDna.json<any>(
      await apiDna.get(
        `national/projectSafeguards/recordById?recordId=${before[0].recordId}`
      )
    ))?.data;
    expect(after.remarks).toBe("Reviewed against the criteria bands");
  });

  test("a role with no register grant is refused, not handed the portfolio", async ({
    apiPd,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    await submitMonitoringReport(apiPd, projectRefId, safeguardsPayload(profile));

    // Ministry mirrors the DNA across most of the registry and is deliberately left out of
    // this one - casl-ability.factory.ts says so in as many words. The routes pass onlyInject
    // to PoliciesGuardEx, which refuses nobody, so without the service's own check this call
    // would come back 200 with every project in the country.
    const apiMinistry = await createApiClient("ministryAdmin");

    const feed = await apiMinistry.post("national/projectSafeguards/register/query", {
      page: 1,
      size: 10,
    });
    expect(feed.status()).toBe(403);

    const versions = await apiMinistry.get(
      `national/projectSafeguards/versions?projectRefId=${encodeURIComponent(projectRefId)}`
    );
    expect(versions.status()).toBe(403);
  });

  test("the overall category follows the certifier's rating, not the developer's", async ({
    apiPd,
    apiIc,
    apiDna,
  }) => {
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    const monitoring = await submitMonitoringReport(
      apiPd,
      projectRefId,
      safeguardsPayload(profile)
    );
    await actionDocument(apiIc, monitoring.refId, "IC_APPROVED");

    const asSubmitted = (await registerRow(apiDna, projectRefId)).derivedRiskCategory;

    // Rate every risk High. The category is the highest of the FINAL ratings, so whatever the
    // developer filed, the record must now read High.
    const riskIds = queryOperationalDb(
      `SELECT "riskId" FROM project_ses_risk r
         JOIN project_ses_record rec ON rec."recordId" = r."recordId"
        WHERE rec."projectRefId" = '${projectRefId}' AND rec."isLatest" AND r.state = 'Active';`
    ).filter(Boolean);
    expect(riskIds.length).toBeGreaterThan(0);

    await submitVerificationReport(apiIc, projectRefId, {
      remarks: "Rated against the criteria bands",
      riskReviews: riskIds.map((riskId) => ({ riskId, significance: "High" })),
    });

    const [derived] = queryOperationalDb(
      `SELECT "derivedRiskCategory" FROM project_ses_record
        WHERE "projectRefId" = '${projectRefId}' AND "isLatest";`
    );
    expect(derived).toBe("High");
    // And the list column follows, since it reads the same stored value.
    expect((await registerRow(apiDna, projectRefId)).derivedRiskCategory).toBe("High");
    expect(asSubmitted).not.toBe("High");
  });

  test("the certifier can read the developer's register, companyId notwithstanding", async ({
    apiIc,
    apiPd,
  }) => {
    // The record carries the developer's companyId, and the PD rule is
    // conditioned on it. The IC's rule deliberately is not: the register it
    // reviews belongs to the developer, so matching on companyId would hide
    // exactly the records the certifier exists to read.
    const { projectRefId } = seedAuthorisedProjectDirect({
      companyId: pdCompanyId,
      independentCertifiers: [icCompanyId],
    });
    const monitoring = await submitMonitoringReport(
      apiPd,
      projectRefId,
      safeguardsPayload(profile)
    );

    const icRes = await apiIc.get(
      `national/projectSafeguards/record?sourceDocumentRefId=${monitoring.refId}`
    );
    expect(icRes.ok()).toBe(true);
    const icRaw = await apiIc.json<any>(icRes);
    expect((icRaw?.data ?? icRaw)?.versionLabel).toBe("V1.0");
  });
});
