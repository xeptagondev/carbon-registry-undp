import { MigrationInterface, QueryRunner } from "typeorm";

// Safeguards step 2 - the project-side risk register.
//
// Step 1 (1788100000000-RiskProfileTemplates) gave the registry a versioned per-sector library
// of SES content. This is what projects write when they consume it: six tables holding one
// monitoring period's reported risks, the measures managing them, the indicators measuring
// those measures, the evidence behind the values, and the certifier's verdicts.
//
// WHY RELATIONAL AT ALL. Every other report step lives as untyped JSON in
// DocumentEntity.content. That renders a report but cannot back a register: you cannot filter a
// jsonb blob by SES standard, chart significance across monitoring periods, or count unverified
// indicators across a portfolio. These rows are a projection written in the same transaction as
// the document, from the same payload; the document stays the thing the report renders from.
//
// VERSIONING. project_ses_record carries V{cycleNumber}.{revisionNumber}. cycleNumber is
// ActivityEntity.version (an activity is one monitoring cycle); revisionNumber counts
// corrections after rejection within that cycle. Note the PARTIAL unique index near the end: it
// is the database-level guarantee behind "one live revision per cycle". TypeORM decorators
// cannot express a WHERE clause and synchronize will not create it, so it exists only because
// it is written out here by hand - the same reason step 1 has two of them.
//
// Note also what is NOT an enum type: overallRiskCategory and derivedRiskCategory are
// character varying. OverallRiskCategory's own comment states it is deliberately not a Postgres
// enum, because it otherwise only ever lands in jsonb and so needs no rename-old/create-new/
// ALTER COLUMN dance to revise. Making it a real type here, on the register of all places,
// would hand that dance back to whoever revises the vocabulary - for a column the register only
// ever groups and displays.
//
// NO FOREIGN KEYS, as everywhere else in this schema.
//
// Written by hand rather than via `migration:generate` - the local dev DB runs with
// synchronize=true (NODE_ENV=dev) and has already auto-synced this schema. Same convention as
// 1788100000000-RiskProfileTemplates.ts.
export class ProjectSafeguardsRegister1788200000000 implements MigrationInterface {
  name = "ProjectSafeguardsRegister1788200000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Every uuid primary key below defaults to uuid_generate_v4(). The baseline and four
    // later migrations call it without ever creating the extension, so it is present in
    // existing databases only because something outside the migration chain enabled it -
    // a fresh database replaying the chain from empty fails on the baseline. This line
    // does not fix that (those migrations run first), it just keeps this one self-contained;
    // CREATE EXTENSION IF NOT EXISTS is the same form InitialReportNdcPeriodRestructure
    // uses for btree_gist.
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);

    // ---- enum types -------------------------------------------------------
    // Named {table}_{column}_enum, lowercased, matching what TypeORM's synchronize generates
    // in dev (NODE_ENV=dev). The entities do not set enumName, so one shared type per
    // vocabulary would leave the dev-synced and migrated schemas describing the same columns
    // differently - which is why SesStandard, SesItemOrigin and AssessmentRating each appear
    // several times below under different names.
    const SECTOR = `'Energy', 'Agriculture', 'Health', 'Education', 'Transport', 'Manufacturing', 'Hospitality', 'Forestry', 'Waste', 'Other'`;
    const SES_STANDARD = `'P-LNOB', 'P-HR', 'P-GEWE', 'P-SR', 'P-ACC', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'CM-RIGHTS', 'CM-BENEFITS', 'R-STAKE', 'R-SCREEN'`;
    const SOURCE_REPORT = `'PDD', 'ValidationReport', 'MonitoringReport', 'VerificationReport'`;
    const SIGNIFICANCE = `'Low', 'Moderate', 'Substantial', 'High'`;
    const ORIGIN = `'Profile', 'Custom'`;
    const RATING = `'Pass', 'NeedsWork', 'Fail', 'NotAssessed'`;

    // record
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_record_sector_enum" AS ENUM(${SECTOR})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_record_sourcereporttype_enum" AS ENUM(${SOURCE_REPORT})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_record_riskcategorysource_enum" AS ENUM('Pdd', 'Validation', 'Developer')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_record_standardsapplied_enum" AS ENUM(${SES_STANDARD})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_record_status_enum" AS ENUM('Submitted', 'Accepted', 'Returned', 'Superseded')`
    );

    // risk
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_risk_origin_enum" AS ENUM(${ORIGIN})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_risk_sesstandards_enum" AS ENUM(${SES_STANDARD})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_risk_suggestedsignificance_enum" AS ENUM(${SIGNIFICANCE})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_risk_significance_enum" AS ENUM(${SIGNIFICANCE})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_risk_validatorsignificance_enum" AS ENUM(${SIGNIFICANCE})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_risk_state_enum" AS ENUM('Active', 'Closed', 'Archived')`
    );

    // measure
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_measure_origin_enum" AS ENUM(${ORIGIN})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_measure_timing_enum" AS ENUM('BeforeImplementation', 'AtOnboarding', 'Ongoing', 'EachSeason', 'Quarterly', 'Annually', 'BeforeFirstPayment', 'Other')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_measure_status_enum" AS ENUM('Planned', 'InProgress', 'Done')`
    );

    // indicator
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_indicator_origin_enum" AS ENUM(${ORIGIN})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_indicator_unit_enum" AS ENUM('%', '#', 'Yes/No', 'Ratio', 'Text')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_indicator_type_enum" AS ENUM('pass_fail', 'progressive')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_indicator_selfrating_enum" AS ENUM(${RATING})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_indicator_vvbrating_enum" AS ENUM(${RATING})`
    );

    // evidence
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_evidence_ownerscope_enum" AS ENUM('Record', 'Risk', 'Measure', 'Indicator')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_evidence_doctype_enum" AS ENUM('SESP', 'ESMP', 'SEP', 'GRM', 'BSP', 'FPIC', 'Report', 'Other')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_evidence_producedby_enum" AS ENUM('ProjectDeveloper', 'ThirdParty', 'Community', 'Government', 'IndependentCertifier')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_evidence_visibility_enum" AS ENUM('Public', 'Authorized', 'Restricted')`
    );

    // assessment
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_assessment_scope_enum" AS ENUM('Record', 'Risk', 'Indicator')`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_assessment_rating_enum" AS ENUM(${RATING})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_assessment_significance_enum" AS ENUM(${SIGNIFICANCE})`
    );
    await queryRunner.query(
      `CREATE TYPE "public"."project_ses_assessment_sourcereporttype_enum" AS ENUM(${SOURCE_REPORT})`
    );

    // ---- record -----------------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "project_ses_record" (
        "recordId" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "projectRefId" character varying NOT NULL,
        "companyId" bigint,
        "activityId" bigint,
        "cycleNumber" integer NOT NULL,
        "revisionNumber" integer NOT NULL DEFAULT 0,
        "versionLabel" character varying NOT NULL,
        "supersedesRecordId" uuid,
        "isLatest" boolean NOT NULL DEFAULT true,
        "sourceReportType" "public"."project_ses_record_sourcereporttype_enum" NOT NULL,
        "sourceDocumentRefId" bigint NOT NULL,
        "sourceDocumentVersion" integer NOT NULL,
        "monitoringPeriodNo" integer,
        "periodStart" bigint,
        "periodEnd" bigint,
        "sector" "public"."project_ses_record_sector_enum" NOT NULL,
        "templateId" uuid,
        "templateVersionId" uuid,
        "templateVersionNumber" integer,
        "profileAvailable" boolean NOT NULL DEFAULT false,
        "overallRiskCategory" character varying,
        "riskCategorySource" "public"."project_ses_record_riskcategorysource_enum",
        "screeningDocumentRefId" uuid,
        "screeningDate" bigint,
        "derivedRiskCategory" character varying,
        "standardsApplied" "public"."project_ses_record_standardsapplied_enum" array,
        "riskCount" integer NOT NULL DEFAULT 0,
        "measureCount" integer NOT NULL DEFAULT 0,
        "indicatorCount" integer NOT NULL DEFAULT 0,
        "status" "public"."project_ses_record_status_enum" NOT NULL DEFAULT 'Submitted',
        "submittedBy" text,
        "submittedTime" bigint NOT NULL,
        "remarks" text,
        "remarksBy" text,
        "remarksTime" bigint,
        "createdTime" bigint NOT NULL,
        "createdBy" text,
        "updatedTime" bigint NOT NULL,
        "updatedBy" text,
        CONSTRAINT "PK_project_ses_record" PRIMARY KEY ("recordId"),
        CONSTRAINT "UQ_project_ses_record_source_document" UNIQUE ("sourceDocumentRefId", "sourceDocumentVersion"),
        CONSTRAINT "UQ_project_ses_record_revision" UNIQUE ("projectRefId", "cycleNumber", "revisionNumber")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_record_project_source" ON "project_ses_record" ("projectRefId", "sourceReportType")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_record_sector_category" ON "project_ses_record" ("sector", "derivedRiskCategory")`
    );

    // ---- risk -------------------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "project_ses_risk" (
        "riskId" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "recordId" uuid NOT NULL,
        "projectRefId" character varying NOT NULL,
        "seq" integer NOT NULL,
        "origin" "public"."project_ses_risk_origin_enum" NOT NULL,
        "profileRiskCode" character varying,
        "profileActivityCode" character varying,
        "activityText" text,
        "statement" text NOT NULL,
        "sesStandards" "public"."project_ses_risk_sesstandards_enum" array,
        "impact" integer,
        "probability" integer,
        "suggestedSignificance" "public"."project_ses_risk_suggestedsignificance_enum",
        "significance" "public"."project_ses_risk_significance_enum",
        "rationale" text,
        "state" "public"."project_ses_risk_state_enum" NOT NULL DEFAULT 'Active',
        "reviewQueueEntryId" uuid,
        "validatorSignificance" "public"."project_ses_risk_validatorsignificance_enum",
        "validatorComment" text,
        "validatedBy" text,
        "validatedTime" bigint,
        "createdTime" bigint NOT NULL,
        "createdBy" text,
        "updatedTime" bigint NOT NULL,
        "updatedBy" text,
        CONSTRAINT "PK_project_ses_risk" PRIMARY KEY ("riskId")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_risk_record_seq" ON "project_ses_risk" ("recordId", "seq")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_risk_project" ON "project_ses_risk" ("projectRefId")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_risk_profile_code" ON "project_ses_risk" ("profileRiskCode")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_risk_significance" ON "project_ses_risk" ("significance")`
    );

    // ---- measure ----------------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "project_ses_measure" (
        "measureId" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "riskId" uuid NOT NULL,
        "recordId" uuid NOT NULL,
        "projectRefId" character varying NOT NULL,
        "seq" integer NOT NULL,
        "origin" "public"."project_ses_measure_origin_enum" NOT NULL,
        "profileMeasureCode" character varying,
        "text" text NOT NULL,
        "responsibleEntity" text,
        "timing" "public"."project_ses_measure_timing_enum",
        "customTiming" text,
        "budgetRef" text,
        "status" "public"."project_ses_measure_status_enum" NOT NULL DEFAULT 'Planned',
        "reviewQueueEntryId" uuid,
        "createdTime" bigint NOT NULL,
        "createdBy" text,
        "updatedTime" bigint NOT NULL,
        "updatedBy" text,
        CONSTRAINT "PK_project_ses_measure" PRIMARY KEY ("measureId")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_measure_risk_seq" ON "project_ses_measure" ("riskId", "seq")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_measure_record" ON "project_ses_measure" ("recordId")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_measure_project" ON "project_ses_measure" ("projectRefId")`
    );

    // ---- indicator --------------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "project_ses_indicator" (
        "indicatorId" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "riskId" uuid NOT NULL,
        "measureId" uuid,
        "recordId" uuid NOT NULL,
        "projectRefId" character varying NOT NULL,
        "seq" integer NOT NULL,
        "origin" "public"."project_ses_indicator_origin_enum" NOT NULL,
        "profileIndicatorCode" character varying,
        "text" text NOT NULL,
        "unit" "public"."project_ses_indicator_unit_enum",
        "type" "public"."project_ses_indicator_type_enum",
        "target" text,
        "baseline" text,
        "criteria" jsonb,
        "meansOfVerification" text,
        "dataSource" text,
        "responsibility" text,
        "disaggregation" character varying array,
        "valueThisPeriod" text,
        "valueNumeric" numeric,
        "selfRating" "public"."project_ses_indicator_selfrating_enum",
        "reviewQueueEntryId" uuid,
        "vvbRating" "public"."project_ses_indicator_vvbrating_enum",
        "vvbComment" text,
        "verifiedBy" text,
        "verifiedTime" bigint,
        "createdTime" bigint NOT NULL,
        "createdBy" text,
        "updatedTime" bigint NOT NULL,
        "updatedBy" text,
        CONSTRAINT "PK_project_ses_indicator" PRIMARY KEY ("indicatorId")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_indicator_risk_seq" ON "project_ses_indicator" ("riskId", "seq")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_indicator_record" ON "project_ses_indicator" ("recordId")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_indicator_project" ON "project_ses_indicator" ("projectRefId")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_indicator_profile_code" ON "project_ses_indicator" ("profileIndicatorCode")`
    );

    // ---- evidence ---------------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "project_ses_evidence" (
        "evidenceId" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "recordId" uuid NOT NULL,
        "projectRefId" character varying NOT NULL,
        "ownerScope" "public"."project_ses_evidence_ownerscope_enum" NOT NULL,
        "ownerId" uuid NOT NULL,
        "docType" "public"."project_ses_evidence_doctype_enum",
        "title" text,
        "storageKey" text,
        "externalUrl" text,
        "fileHash" character varying,
        "evidenceDate" bigint,
        "producedBy" "public"."project_ses_evidence_producedby_enum",
        "visibility" "public"."project_ses_evidence_visibility_enum" NOT NULL DEFAULT 'Authorized',
        "disclosedTime" bigint,
        "createdTime" bigint NOT NULL,
        "createdBy" text,
        "updatedTime" bigint NOT NULL,
        "updatedBy" text,
        CONSTRAINT "PK_project_ses_evidence" PRIMARY KEY ("evidenceId")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_evidence_owner" ON "project_ses_evidence" ("ownerScope", "ownerId")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_evidence_record" ON "project_ses_evidence" ("recordId")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_evidence_project_visibility" ON "project_ses_evidence" ("projectRefId", "visibility")`
    );

    // ---- assessment -------------------------------------------------------
    await queryRunner.query(`
      CREATE TABLE "project_ses_assessment" (
        "assessmentId" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "recordId" uuid NOT NULL,
        "projectRefId" character varying NOT NULL,
        "scope" "public"."project_ses_assessment_scope_enum" NOT NULL,
        "targetId" uuid,
        "rating" "public"."project_ses_assessment_rating_enum",
        "significance" "public"."project_ses_assessment_significance_enum",
        "comment" text,
        "sourceReportType" "public"."project_ses_assessment_sourcereporttype_enum" NOT NULL,
        "sourceDocumentRefId" bigint NOT NULL,
        "sourceDocumentVersion" integer NOT NULL,
        "assessedBy" text,
        "assessedByCompanyId" bigint,
        "assessedTime" bigint NOT NULL,
        "createdTime" bigint NOT NULL,
        "createdBy" text,
        "updatedTime" bigint NOT NULL,
        "updatedBy" text,
        CONSTRAINT "PK_project_ses_assessment" PRIMARY KEY ("assessmentId"),
        CONSTRAINT "UQ_project_ses_assessment_target" UNIQUE ("scope", "targetId", "sourceDocumentRefId", "sourceDocumentVersion")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_assessment_record" ON "project_ses_assessment" ("recordId")`
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_project_ses_assessment_project_rating" ON "project_ses_assessment" ("projectRefId", "rating")`
    );

    // ---- partial unique indexes -------------------------------------------
    // One live revision per monitoring cycle. The plain UNIQUE above already stops the same
    // revisionNumber twice; this is what stops V1.0 and V1.1 both claiming to be current, which
    // is the state every "latest register" read depends on not existing. A decorator cannot
    // express the WHERE, and synchronize will not create it.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_project_ses_one_latest_per_cycle"
        ON "project_ses_record" ("projectRefId", "cycleNumber")
        WHERE "isLatest" = true
    `);

    // The record-scope assessment - the certifier's Remarks note - carries a NULL targetId, and
    // Postgres treats NULLs as distinct in a UNIQUE constraint, so UQ_project_ses_assessment_target
    // does not actually de-duplicate it. This does: one Remarks row per verification report
    // version. Without it a re-submit of the same version appends a second note rather than
    // replacing the first.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_project_ses_assessment_record_scope"
        ON "project_ses_assessment" ("sourceDocumentRefId", "sourceDocumentVersion")
        WHERE "scope" = 'Record'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "UQ_project_ses_assessment_record_scope"`
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_project_ses_one_latest_per_cycle"`);

    await queryRunner.query(`DROP TABLE IF EXISTS "project_ses_assessment"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "project_ses_evidence"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "project_ses_indicator"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "project_ses_measure"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "project_ses_risk"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "project_ses_record"`);

    const types = [
      "project_ses_assessment_sourcereporttype_enum",
      "project_ses_assessment_rating_enum",
      "project_ses_assessment_scope_enum",
      "project_ses_evidence_visibility_enum",
      "project_ses_evidence_producedby_enum",
      "project_ses_evidence_doctype_enum",
      "project_ses_evidence_ownerscope_enum",
      "project_ses_indicator_selfrating_enum",
      "project_ses_indicator_type_enum",
      "project_ses_indicator_unit_enum",
      "project_ses_indicator_vvbrating_enum",
      "project_ses_indicator_origin_enum",
      "project_ses_measure_status_enum",
      "project_ses_measure_timing_enum",
      "project_ses_measure_origin_enum",
      "project_ses_risk_state_enum",
      "project_ses_assessment_significance_enum",
      "project_ses_risk_significance_enum",
      "project_ses_risk_validatorsignificance_enum",
      "project_ses_risk_suggestedsignificance_enum",
      "project_ses_risk_sesstandards_enum",
      "project_ses_risk_origin_enum",
      "project_ses_record_status_enum",
      "project_ses_record_standardsapplied_enum",
      "project_ses_record_riskcategorysource_enum",
      "project_ses_record_sourcereporttype_enum",
      "project_ses_record_sector_enum",
    ];

    for (const type of types) {
      await queryRunner.query(`DROP TYPE IF EXISTS "public"."${type}"`);
    }
  }
}
