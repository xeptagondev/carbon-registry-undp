import { MigrationInterface, QueryRunner } from "typeorm";

// Safeguards step 3 - the Risk Register list page's feed.
//
// A view only: step 2's tables already hold everything the register shows. See
// project.ses.register.summary.view.entity.ts for why the "newest record per project" resolution
// belongs in SQL rather than in the service.
export class ProjectSesRegisterSummary1788300000000 implements MigrationInterface {
  name = "ProjectSesRegisterSummary1788300000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE VIEW "project_ses_register_summary_view_entity" AS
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
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP VIEW IF EXISTS "project_ses_register_summary_view_entity"`
    );
  }
}
