import { MigrationInterface, QueryRunner } from "typeorm";

// Adds COMMIT_FAILED to cadtrust_sync_record.syncStatus: a record that was
// staged on the CAD Trust node but whose commit failed. Unlike FAILED it is
// never re-staged by reconcile (that published duplicates); the next
// successful commit flips it to COMMITTED. See CadTrustSyncStatus.
//
// ALTER TYPE ADD VALUE is transaction-safe on Postgres 12+ as long as the new
// label is not used in the same transaction. Existing rows are left as they are.
const SYNC_STATUS_ENUM = `"public"."cadtrust_sync_record_syncstatus_enum"`;

export class CadTrustSyncCommitFailed1788600000000 implements MigrationInterface {
  name = "CadTrustSyncCommitFailed1788600000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE ${SYNC_STATUS_ENUM} ADD VALUE IF NOT EXISTS 'COMMIT_FAILED'`
    );
  }

  public async down(): Promise<void> {
    // No-op, like the other CAD Trust migrations: Postgres has no DROP VALUE,
    // and an unused label is harmless.
  }
}
