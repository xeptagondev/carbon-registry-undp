import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";

import { UtilModule } from "../util/util.module";
import { RiskProfileTemplateModule } from "../risk-profile-template/risk-profile-template.module";

import { ProjectSesRecord } from "../entities/project.ses.record.entity";
import { ProjectSesRisk } from "../entities/project.ses.risk.entity";
import { ProjectSesMeasure } from "../entities/project.ses.measure.entity";
import { ProjectSesIndicator } from "../entities/project.ses.indicator.entity";
import { ProjectSesEvidence } from "../entities/project.ses.evidence.entity";
import { ProjectSesAssessment } from "../entities/project.ses.assessment.entity";
import { ProjectSesRegisterSummaryViewEntity } from "../view-entities/project.ses.register.summary.view.entity";

import { ProjectSafeguardsService } from "./project-safeguards.service";
import { ProjectSafeguardsQueryService } from "./project-safeguards-query.service";

// Safeguards step 2 - the project-side risk register that consumes a published Risk Profile
// Template and feeds its review queue.
//
// DocumentManagementModule imports this, never the reverse. The register is written from inside
// addDocument's transaction, so the dependency has to run that way round; the projection takes
// the caller's EntityManager rather than reaching back for a document service.
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProjectSesRecord,
      ProjectSesRisk,
      ProjectSesMeasure,
      ProjectSesIndicator,
      ProjectSesEvidence,
      ProjectSesAssessment,
      // Read-only: the Risk Register list page's feed.
      ProjectSesRegisterSummaryViewEntity,
    ]),
    UtilModule,
    RiskProfileTemplateModule,
  ],
  providers: [ProjectSafeguardsService, ProjectSafeguardsQueryService],
  exports: [ProjectSafeguardsService, ProjectSafeguardsQueryService],
})
export class ProjectSafeguardsModule {}
