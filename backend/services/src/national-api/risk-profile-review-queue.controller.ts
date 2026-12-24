import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { JwtAuthGuard } from "@app/shared/auth/guards/jwt-auth.guard";
import { SafeguardsEnabledGuard } from "@app/shared/auth/guards/safeguards-enabled.guard";
import { Action } from "@app/shared/casl/action.enum";
import { PoliciesGuardEx } from "@app/shared/casl/policy.guard";
import { RiskProfileReviewQueueEntry } from "@app/shared/entities/risk.profile.review.queue.entry.entity";
import { RiskProfileReviewQueueService } from "@app/shared/risk-profile-template/risk-profile-review-queue.service";
import {
  RiskProfileReviewAddDto,
  RiskProfileReviewQueueQueryDto,
  RiskProfileReviewRejectDto,
} from "@app/shared/dto/risk.profile.review.queue.dto";

// The registry's inbox for developers' free-text "Other" entries.
//
// A separate controller from the template, and guarded on its own CASL subject, so that a
// role which may READ templates (project developers, certifiers) does not thereby see what
// other companies submitted. Only a government Root/Admin has any grant on this subject.
//
// There is deliberately no producer route: entries are raised by the project-side risk
// register (step 2) through RiskProfileReviewQueueService.enqueue(), inside its own
// report-submit transaction. In step 1 the queue is read-and-decide only, and stays empty.
@ApiTags("Risk Profile Review Queue")
@ApiBearerAuth()
// 404 for the whole controller when the Safeguards module is off (SAFEGUARDS_ENABLED=false).
@UseGuards(SafeguardsEnabledGuard)
@Controller("riskProfileReviewQueue")
export class RiskProfileReviewQueueController {
  constructor(private readonly reviewQueueService: RiskProfileReviewQueueService) {}

  @ApiBearerAuth()
  @UseGuards(
    JwtAuthGuard,
    PoliciesGuardEx(true, Action.Read, RiskProfileReviewQueueEntry)
  )
  @Post("query")
  query(@Body() query: RiskProfileReviewQueueQueryDto, @Request() req) {
    return this.reviewQueueService.query(query, req.abilityCondition);
  }

  @ApiBearerAuth()
  @UseGuards(
    JwtAuthGuard,
    PoliciesGuardEx(true, Action.Read, RiskProfileReviewQueueEntry)
  )
  @Get("get")
  get(@Query("entryId") entryId: string) {
    return this.reviewQueueService.get(entryId);
  }

  // The badge on the Review Queue tab.
  @ApiBearerAuth()
  @UseGuards(
    JwtAuthGuard,
    PoliciesGuardEx(true, Action.Read, RiskProfileReviewQueueEntry)
  )
  @Get("pendingCount")
  pendingCount(@Query("templateId") templateId: string) {
    return this.reviewQueueService.pendingCount(templateId);
  }

  // Creates the item through the same service the editor uses, so an accepted submission
  // is indistinguishable from one the registry typed itself. Refused with a 409 when no
  // draft is open, which the UI turns into "Create draft V8 first".
  @ApiBearerAuth()
  @UseGuards(
    JwtAuthGuard,
    PoliciesGuardEx(true, Action.Update, RiskProfileReviewQueueEntry)
  )
  @Put("addToDraft")
  addToDraft(@Body() dto: RiskProfileReviewAddDto, @Request() req) {
    return this.reviewQueueService.addToDraft(dto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(
    JwtAuthGuard,
    PoliciesGuardEx(true, Action.Update, RiskProfileReviewQueueEntry)
  )
  @Put("reject")
  reject(@Body() dto: RiskProfileReviewRejectDto, @Request() req) {
    return this.reviewQueueService.reject(dto, req.user);
  }
}
