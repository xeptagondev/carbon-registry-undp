import { MigrationInterface, QueryRunner } from "typeorm";

// Safeguards step 1 - the Risk Profile Template (UNDP SES).
//
// One template per project sector; each template has an ACTIVE published version and at
// most one DRAFT. Versioning is copy-on-draft-create: opening a draft deep-copies every
// item and link row under a new versionId, so reading any version is a flat equality and
// published versions are never rewritten.
//
// Every intra-template reference is by CODE (A1, R01, M01, SES1) scoped to a versionId,
// never by row uuid - that is what makes the clone a field swap rather than an
// id-remapping exercise across four tables. Codes are stable across versions and are
// never reused while anything still holds them - all four kinds via the next*Seq
// high-water marks on risk_profile_template, so every sector numbers its own items from
// one. Discarding a draft recomputes those counters from the rows that survive, which
// frees the codes the draft had taken.
//
// Note the two PARTIAL unique indexes near the end: they are the database-level guarantee
// behind "one draft and one active per template". TypeORM decorators cannot express a
// WHERE clause and synchronize will not create them, so they only exist because they are
// written out here by hand.
//
// Written by hand rather than via `migration:generate` - the local dev DB runs with
// synchronize=true (NODE_ENV=dev) and has already auto-synced this schema. Same
// convention as 1786700000000-CaLifecycleAndAuthorizedEntities.ts.
export class RiskProfileTemplates1788100000000 implements MigrationInterface {
  name = "RiskProfileTemplates1788100000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ---- enum types -------------------------------------------------------
    // Named {table}_{column}_enum, matching what TypeORM's synchronize generates in dev
    // (NODE_ENV=dev). The entities do not set enumName, so one shared type here would
    // leave the dev-synced and migrated schemas describing the same columns differently.
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_template_sector_enum" AS ENUM('Energy', 'Agriculture', 'Health', 'Education', 'Transport', 'Manufacturing', 'Hospitality', 'Forestry', 'Waste', 'Other')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_template_version_status_enum" AS ENUM('Draft', 'Active', 'Superseded')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_activity_status_enum" AS ENUM('Active', 'Archived')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_risk_status_enum" AS ENUM('Active', 'Archived')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_risk_sesstandards_enum" AS ENUM('P-LNOB', 'P-HR', 'P-GEWE', 'P-SR', 'P-ACC', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'CM-RIGHTS', 'CM-BENEFITS', 'R-STAKE', 'R-SCREEN')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_measure_status_enum" AS ENUM('Active', 'Archived')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_indicator_status_enum" AS ENUM('Active', 'Archived')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_indicator_unit_enum" AS ENUM('%', '#', 'Yes/No', 'Ratio', 'Text')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_indicator_type_enum" AS ENUM('pass_fail', 'progressive')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_review_queue_entry_sector_enum" AS ENUM('Energy', 'Agriculture', 'Health', 'Education', 'Transport', 'Manufacturing', 'Hospitality', 'Forestry', 'Waste', 'Other')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_review_queue_entry_itemtype_enum" AS ENUM('Activity', 'Risk', 'Measure', 'Indicator')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_review_queue_entry_linkedtotype_enum" AS ENUM('Activity', 'Risk', 'Measure', 'Indicator')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_review_queue_entry_reporttype_enum" AS ENUM('PDD', 'MonitoringReport')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."risk_profile_review_queue_entry_status_enum" AS ENUM('Pending', 'Added', 'Rejected')`
    );

    // ---- template head ----------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "risk_profile_template" (
        "templateId" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "sector" "public"."risk_profile_template_sector_enum" NOT NULL,
        "activeVersionId" uuid,
        "draftVersionId" uuid,
        "nextActivitySeq" integer NOT NULL DEFAULT 0,
        "nextRiskSeq" integer NOT NULL DEFAULT 0,
        "nextMeasureSeq" integer NOT NULL DEFAULT 0,
        "nextIndicatorSeq" integer NOT NULL DEFAULT 0,
        "createdTime" bigint NOT NULL,
        "createdBy" text,
        "updatedTime" bigint NOT NULL,
        "updatedBy" text,
        CONSTRAINT "PK_risk_profile_template" PRIMARY KEY ("templateId"),
        CONSTRAINT "UQ_risk_profile_template_sector" UNIQUE ("sector")
      )
    `);

    // ---- versions ---------------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "risk_profile_template_version" (
        "versionId" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "templateId" uuid NOT NULL,
        "versionNumber" integer NOT NULL,
        "status" "public"."risk_profile_template_version_status_enum" NOT NULL DEFAULT 'Draft',
        "releaseNote" text,
        "clonedFromVersionId" uuid,
        "lastSavedTime" bigint,
        "lastSavedBy" text,
        "publishedTime" bigint,
        "publishedBy" text,
        "ledgerTxId" text,
        "createdTime" bigint NOT NULL,
        "createdBy" text,
        CONSTRAINT "PK_risk_profile_template_version" PRIMARY KEY ("versionId"),
        CONSTRAINT "UQ_risk_profile_template_version_number" UNIQUE ("templateId", "versionNumber")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_risk_profile_version_template_status" ON "risk_profile_template_version" ("templateId", "status")`
    );

    // ---- items ------------------------------------------------------------
    // The four item tables share a common shape; only the type-specific columns differ.
    const itemColumns = (kind: string) => `
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "templateId" uuid NOT NULL,
      "versionId" uuid NOT NULL,
      "code" character varying NOT NULL,
      "codeSeq" integer NOT NULL,
      "description" text NOT NULL,
      "sortOrder" integer NOT NULL DEFAULT 0,
      "status" "public"."risk_profile_${kind}_status_enum" NOT NULL DEFAULT 'Active',
      "archiveReason" text,
      "archivedBy" text,
      "archivedTime" bigint,
      "revisedInVersion" integer,
      "createdTime" bigint NOT NULL,
      "createdBy" text,
      "updatedTime" bigint NOT NULL,
      "updatedBy" text
    `;

    await queryRunner.query(`
      CREATE TABLE "risk_profile_activity" (
        ${itemColumns("activity")},
        "name" text NOT NULL,
        CONSTRAINT "PK_risk_profile_activity" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_risk_profile_activity_code" UNIQUE ("versionId", "code")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "risk_profile_risk" (
        ${itemColumns("risk")},
        "activityCode" character varying NOT NULL,
        "sesStandards" "public"."risk_profile_risk_sesstandards_enum" array NOT NULL,
        CONSTRAINT "PK_risk_profile_risk" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_risk_profile_risk_code" UNIQUE ("versionId", "code")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "risk_profile_measure" (
        ${itemColumns("measure")},
        CONSTRAINT "PK_risk_profile_measure" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_risk_profile_measure_code" UNIQUE ("versionId", "code")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE "risk_profile_indicator" (
        ${itemColumns("indicator")},
        "unit" "public"."risk_profile_indicator_unit_enum" NOT NULL,
        "target" text,
        "meansOfVerification" character varying array,
        "type" "public"."risk_profile_indicator_type_enum" NOT NULL,
        "criteria" jsonb NOT NULL,
        "sexDisaggregated" boolean NOT NULL DEFAULT false,
        "dataSourceHint" text,
        CONSTRAINT "PK_risk_profile_indicator" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_risk_profile_indicator_code" UNIQUE ("versionId", "code")
      )
    `);

    for (const t of ["activity", "risk", "measure", "indicator"]) {
      await queryRunner.query(
        `CREATE INDEX "IDX_risk_profile_${t}_version_status" ON "risk_profile_${t}" ("versionId", "status")`
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_risk_profile_${t}_template" ON "risk_profile_${t}" ("templateId")`
      );
    }
    await queryRunner.query(
      `CREATE INDEX "IDX_risk_profile_risk_version_activity" ON "risk_profile_risk" ("versionId", "activityCode")`
    );

    // ---- links ------------------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "risk_profile_risk_measure_link" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "templateId" uuid NOT NULL,
        "versionId" uuid NOT NULL,
        "riskCode" character varying NOT NULL,
        "measureCode" character varying NOT NULL,
        "createdTime" bigint NOT NULL,
        "createdBy" text,
        CONSTRAINT "PK_risk_profile_risk_measure_link" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_risk_profile_risk_measure_link" UNIQUE ("versionId", "riskCode", "measureCode")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_risk_profile_rm_link_measure" ON "risk_profile_risk_measure_link" ("versionId", "measureCode")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_risk_profile_rm_link_template" ON "risk_profile_risk_measure_link" ("templateId")`
    );

    await queryRunner.query(`
      CREATE TABLE "risk_profile_risk_indicator_link" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "templateId" uuid NOT NULL,
        "versionId" uuid NOT NULL,
        "riskCode" character varying NOT NULL,
        "indicatorCode" character varying NOT NULL,
        "sortOrder" integer NOT NULL DEFAULT 0,
        "createdTime" bigint NOT NULL,
        "createdBy" text,
        CONSTRAINT "PK_risk_profile_risk_indicator_link" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_risk_profile_risk_indicator_link" UNIQUE ("versionId", "riskCode", "indicatorCode")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_risk_profile_ri_link_indicator" ON "risk_profile_risk_indicator_link" ("versionId", "indicatorCode")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_risk_profile_ri_link_template" ON "risk_profile_risk_indicator_link" ("templateId")`
    );

    // ---- review queue -----------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "risk_profile_review_queue_entry" (
        "entryId" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "sector" "public"."risk_profile_review_queue_entry_sector_enum" NOT NULL,
        "templateId" uuid,
        "itemType" "public"."risk_profile_review_queue_entry_itemtype_enum" NOT NULL,
        "submittedText" text NOT NULL,
        "submittedUnit" text,
        "submittedTarget" text,
        "submittedMeansOfVerification" character varying array,
        "projectRefId" character varying NOT NULL,
        "projectName" text,
        "reportType" "public"."risk_profile_review_queue_entry_reporttype_enum" NOT NULL,
        "reportVersion" character varying,
        "reportId" character varying,
        "pinnedVersionId" uuid,
        "pinnedVersionNumber" integer,
        "linkedToType" "public"."risk_profile_review_queue_entry_linkedtotype_enum",
        "linkedToCodes" character varying array,
        "submittedBy" text NOT NULL,
        "submittedByCompanyId" bigint,
        "submittedTime" bigint NOT NULL,
        "status" "public"."risk_profile_review_queue_entry_status_enum" NOT NULL DEFAULT 'Pending',
        "resultingItemCode" character varying,
        "resultingVersionId" uuid,
        "rejectReason" text,
        "reviewNote" text,
        "reviewedBy" text,
        "reviewedTime" bigint,
        "sourceKey" character varying,
        CONSTRAINT "PK_risk_profile_review_queue_entry" PRIMARY KEY ("entryId"),
        CONSTRAINT "UQ_risk_profile_review_entry_source" UNIQUE ("sourceKey")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_risk_profile_review_template_status" ON "risk_profile_review_queue_entry" ("templateId", "status")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_risk_profile_review_project" ON "risk_profile_review_queue_entry" ("projectRefId")`
    );

    // ---- the one-draft / one-active guarantee ------------------------------
    // Partial unique indexes. Without these the rule is only enforced in application code,
    // and a concurrent request or a bug would silently leave a template with two drafts.
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_risk_profile_one_draft_per_template" ON "risk_profile_template_version" ("templateId") WHERE "status" = 'Draft'`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_risk_profile_one_active_per_template" ON "risk_profile_template_version" ("templateId") WHERE "status" = 'Active'`
    );

    // ---- list-page view ---------------------------------------------------
    await queryRunner.query(`
      CREATE VIEW "risk_profile_template_summary_view_entity" AS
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
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP VIEW IF EXISTS "risk_profile_template_summary_view_entity"`
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_risk_profile_one_active_per_template"`
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_risk_profile_one_draft_per_template"`
    );

    await queryRunner.query(`DROP TABLE IF EXISTS "risk_profile_review_queue_entry"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "risk_profile_risk_indicator_link"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "risk_profile_risk_measure_link"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "risk_profile_indicator"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "risk_profile_measure"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "risk_profile_risk"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "risk_profile_activity"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "risk_profile_template_version"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "risk_profile_template"`);

    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_review_queue_entry_status_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_review_queue_entry_reporttype_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_review_queue_entry_linkedtotype_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_review_queue_entry_itemtype_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_review_queue_entry_sector_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_indicator_unit_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_indicator_type_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_indicator_status_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_measure_status_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_risk_sesstandards_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_risk_status_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_activity_status_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_template_version_status_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."risk_profile_template_sector_enum"`);
  }
}
