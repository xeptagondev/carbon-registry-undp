import { ViewColumn, ViewEntity } from "typeorm";

// Backs the Risk Profile Template list page: one row per sector template, with the item
// counts, both version numbers, who saved last and when, and the pending review count.
//
// The counts come from the DRAFT version when one is open, otherwise the ACTIVE version -
// which is what the editor header shows ("4 activities - 24 risks - ..."), so the list and
// the editor never disagree. "displayVersionId" is that resolved version.
//
// This exists so the list is a single paginated query that QueryDto can also sort by
// riskCount; per-row subqueries in the service would be N+1 and unsortable.
@ViewEntity({
  expression: `
    SELECT
      t."templateId",
      t."sector",
      t."activeVersionId",
      av."versionNumber" AS "activeVersionNumber",
      av."publishedTime" AS "activePublishedTime",
      av."publishedBy" AS "activePublishedBy",
      t."draftVersionId",
      dv."versionNumber" AS "draftVersionNumber",
      COALESCE(t."draftVersionId", t."activeVersionId") AS "displayVersionId",
      COALESCE(dv."lastSavedTime", av."lastSavedTime", av."publishedTime") AS "lastSavedTime",
      COALESCE(dv."lastSavedBy", av."lastSavedBy", av."publishedBy") AS "lastSavedBy",
      (SELECT COUNT(*) FROM "risk_profile_activity" a
        WHERE a."versionId" = COALESCE(t."draftVersionId", t."activeVersionId")
          AND a."status" = 'Active')::int AS "activityCount",
      (SELECT COUNT(*) FROM "risk_profile_risk" r
        WHERE r."versionId" = COALESCE(t."draftVersionId", t."activeVersionId")
          AND r."status" = 'Active')::int AS "riskCount",
      (SELECT COUNT(*) FROM "risk_profile_measure" m
        WHERE m."versionId" = COALESCE(t."draftVersionId", t."activeVersionId")
          AND m."status" = 'Active')::int AS "measureCount",
      (SELECT COUNT(*) FROM "risk_profile_indicator" i
        WHERE i."versionId" = COALESCE(t."draftVersionId", t."activeVersionId")
          AND i."status" = 'Active')::int AS "indicatorCount",
      (SELECT COUNT(*) FROM "risk_profile_review_queue_entry" q
        WHERE q."templateId" = t."templateId"
          AND q."status" = 'Pending')::int AS "pendingReviewCount"
    FROM "risk_profile_template" t
    LEFT JOIN "risk_profile_template_version" av ON av."versionId" = t."activeVersionId"
    LEFT JOIN "risk_profile_template_version" dv ON dv."versionId" = t."draftVersionId"
  `,
})
export class RiskProfileTemplateSummaryViewEntity {
  @ViewColumn()
  templateId: string;

  @ViewColumn()
  sector: string;

  @ViewColumn()
  activeVersionId: string;

  @ViewColumn()
  activeVersionNumber: number;

  @ViewColumn()
  activePublishedTime: number;

  @ViewColumn()
  activePublishedBy: string;

  @ViewColumn()
  draftVersionId: string;

  @ViewColumn()
  draftVersionNumber: number;

  @ViewColumn()
  displayVersionId: string;

  @ViewColumn()
  lastSavedTime: number;

  @ViewColumn()
  lastSavedBy: string;

  @ViewColumn()
  activityCount: number;

  @ViewColumn()
  riskCount: number;

  @ViewColumn()
  measureCount: number;

  @ViewColumn()
  indicatorCount: number;

  @ViewColumn()
  pendingReviewCount: number;
}
