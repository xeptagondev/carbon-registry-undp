import { MigrationInterface, QueryRunner } from "typeorm";

// Adds `submittedSesStandards` to the Risk Profile review queue.
//
// A developer who types their own risk on the Monitoring Report's safeguards step still picks
// its SES standards there - the one part of a custom risk that arrives already structured. The
// queue entry had nowhere to carry them, so the curator had to choose them again from scratch
// while adding the risk to a draft. It is the missing sibling of submittedUnit, submittedTarget
// and submittedMeansOfVerification, which carry the equivalent for a custom indicator.
//
// A separate migration rather than a line in 1788100000000-RiskProfileTemplates, which created
// this table: that one has already shipped, and TypeORM skips any migration whose name is
// recorded in the migrations table, so editing it would add the column on a fresh database and
// never on one that already ran it. The local dev DB hides the difference entirely - it is built
// by synchronize, which reads the entity and adds the column whatever the migrations say.
export class AddSubmittedSesStandardsToReviewQueue1788300000000
  implements MigrationInterface
{
  name = "AddSubmittedSesStandardsToReviewQueue1788300000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    // IF NOT EXISTS because synchronize may already have added it on an environment that ran
    // with DB_SYNCHRONIZE=true before this migration reached it.
    await queryRunner.query(
      `ALTER TABLE "risk_profile_review_queue_entry"
         ADD COLUMN IF NOT EXISTS "submittedSesStandards" character varying array`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "risk_profile_review_queue_entry"
         DROP COLUMN IF EXISTS "submittedSesStandards"`
    );
  }
}
