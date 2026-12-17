import { MigrationInterface, QueryRunner } from "typeorm";

// Safeguards: the project's overall risk category is the highest of its Active risks' FINAL
// ratings - the certifier's where they gave one, the developer's otherwise.
//
// The write path now re-rolls the category whenever a Verification Report files per-risk
// verdicts. This backfills the records written before it did: a register verified under the old
// rule kept the developer's self-assessment as the project's category even where the certifier
// had revised it upward, which is the one number on the Risk Register that has to be right.
//
// Data only, no schema change. The ladder is spelled out as an array rather than compared as an
// enum: both enums are plain varchar columns here, and ordering them by label would read
// High < Low < Moderate < Substantial.
const LADDER = `ARRAY['Low','Moderate','Substantial','High']`;

export class ProjectSesFinalRiskCategory1788400000000 implements MigrationInterface {
  name = "ProjectSesFinalRiskCategory1788400000000";

  private async reroll(queryRunner: QueryRunner, expression: string): Promise<void> {
    await queryRunner.query(`
      UPDATE "project_ses_record" rec
         SET "derivedRiskCategory" = f."category"
        FROM (
          SELECT r."recordId",
                 (${LADDER})[
                   MAX(array_position(${LADDER}, ${expression}))
                 ] AS "category"
            FROM "project_ses_risk" r
           WHERE r."state" = 'Active'
           GROUP BY r."recordId"
        ) f
       WHERE f."recordId" = rec."recordId"
         AND rec."derivedRiskCategory" IS DISTINCT FROM f."category"
    `);
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    // COALESCE is the rule: the validator's verdict wins, and a risk nobody reviewed keeps the
    // developer's rating. A record whose risks are all unrated comes out null - "not rated",
    // which is deliberately not Low.
    await this.reroll(
      queryRunner,
      `COALESCE(r."validatorSignificance"::text, r."significance"::text)`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Back to the old rule - the developer's rating alone. The certifier's verdicts are
    // untouched by either direction; only the roll-up is rewritten.
    await this.reroll(queryRunner, `r."significance"::text`);
  }
}
