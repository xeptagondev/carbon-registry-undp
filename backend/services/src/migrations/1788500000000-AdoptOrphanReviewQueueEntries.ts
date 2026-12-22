import { MigrationInterface, QueryRunner } from "typeorm";

// Hands Risk Profile review queue entries that were raised before their sector had a template to
// the template that now exists for that sector.
//
// RiskProfileReviewQueueService.enqueue stores templateId = null when the sector has no template
// yet, so a developer's "Other" item is captured rather than dropped. Until this fix nothing ever
// filled it in afterwards, and the Review Queue reads by templateId, so those entries stayed
// invisible to the registry for good. RiskProfileTemplateService.create now adopts them as the
// template is created; this migration recovers the ones stranded before that change shipped.
//
// Data only, and safe to re-run: it touches nothing but rows whose templateId is still null.
export class AdoptOrphanReviewQueueEntries1788500000000 implements MigrationInterface {
  name = "AdoptOrphanReviewQueueEntries1788500000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "risk_profile_review_queue_entry" e
          SET "templateId" = t."templateId"
         FROM "risk_profile_template" t
        WHERE e."templateId" IS NULL
          AND e."sector"::text = t."sector"::text`
    );
  }

  // Deliberately a no-op. Once adopted, an entry is indistinguishable from one queued after the
  // template existed, so there is no way to tell which rows to put back to null - and putting
  // them back would only hide them from the registry again.
  public async down(): Promise<void> {
    return;
  }
}
