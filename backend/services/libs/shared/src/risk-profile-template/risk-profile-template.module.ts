import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { UtilModule } from "../util/util.module";
import { LedgerDbModule } from "../ledger-db/ledger-db.module";
import { RiskProfileTemplate } from "../entities/risk.profile.template.entity";
import { RiskProfileTemplateVersion } from "../entities/risk.profile.template.version.entity";
import { RiskProfileActivity } from "../entities/risk.profile.activity.entity";
import { RiskProfileRisk } from "../entities/risk.profile.risk.entity";
import { RiskProfileMeasure } from "../entities/risk.profile.measure.entity";
import { RiskProfileIndicator } from "../entities/risk.profile.indicator.entity";
import { RiskProfileRiskMeasureLink } from "../entities/risk.profile.risk.measure.link.entity";
import { RiskProfileRiskIndicatorLink } from "../entities/risk.profile.risk.indicator.link.entity";
import { RiskProfileReviewQueueEntry } from "../entities/risk.profile.review.queue.entry.entity";
import { RiskProfileTemplateSummaryViewEntity } from "../view-entities/risk.profile.template.summary.view.entity";
import { RiskProfileTemplateService } from "./risk-profile-template.service";
import { RiskProfileItemService } from "./risk-profile-item.service";
import { RiskProfileReviewQueueService } from "./risk-profile-review-queue.service";

// Safeguards step 1 - the registry-admin side of the UNDP SES Risk Profile Template.
//
// The project-side risk register that consumes a published template, and that feeds the
// review queue, is step 2 and lives elsewhere.
@Module({
  imports: [
    TypeOrmModule.forFeature([
      RiskProfileTemplate,
      RiskProfileTemplateVersion,
      RiskProfileActivity,
      RiskProfileRisk,
      RiskProfileMeasure,
      RiskProfileIndicator,
      RiskProfileRiskMeasureLink,
      RiskProfileRiskIndicatorLink,
      RiskProfileReviewQueueEntry,
      RiskProfileTemplateSummaryViewEntity,
    ]),
    UtilModule,
    LedgerDbModule,
  ],
  providers: [
    RiskProfileTemplateService,
    RiskProfileItemService,
    RiskProfileReviewQueueService,
  ],
  exports: [
    RiskProfileTemplateService,
    RiskProfileItemService,
    RiskProfileReviewQueueService,
  ],
})
export class RiskProfileTemplateModule {}
