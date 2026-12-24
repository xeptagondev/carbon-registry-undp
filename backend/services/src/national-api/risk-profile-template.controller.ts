import {
  Body,
  Controller,
  Get,
  Param,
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
import { RiskProfileTemplate } from "@app/shared/entities/risk.profile.template.entity";
import { ProjectSectorEnum } from "@app/shared/enum/project.sector.enum";

import { RiskProfileTemplateService } from "@app/shared/risk-profile-template/risk-profile-template.service";
import { RiskProfileItemService } from "@app/shared/risk-profile-template/risk-profile-item.service";

import { QueryDto } from "@app/shared/dto/query.dto";
import { RiskProfileTemplateCreateDto } from "@app/shared/dto/risk.profile.template.create.dto";
import {
  RiskProfileReleaseNoteDto,
  RiskProfileTemplateIdDto,
  RiskProfileVersionPublishDto,
} from "@app/shared/dto/risk.profile.version.publish.dto";
import { RiskProfileItemQueryDto } from "@app/shared/dto/risk.profile.item.query.dto";
import {
  RiskProfileIndicatorOrderDto,
  RiskProfileItemArchiveDto,
  RiskProfileItemIdDto,
} from "@app/shared/dto/risk.profile.item.action.dto";
import {
  RiskProfileActivityCreateDto,
  RiskProfileActivityUpdateDto,
  RiskProfileIndicatorCreateDto,
  RiskProfileIndicatorUpdateDto,
  RiskProfileMeasureCreateDto,
  RiskProfileMeasureUpdateDto,
  RiskProfileRiskCreateDto,
  RiskProfileRiskUpdateDto,
} from "@app/shared/dto/risk.profile.item.write.dto";

// The registry-admin side of the UNDP SES Risk Profile Template: a per-sector library of
// project activities, safeguards risks, management measures and monitoring indicators,
// versioned and published for projects to load.
//
// Two CASL subjects are in play. Template routes guard on RiskProfileTemplate, which
// developers and certifiers can Read. Review-queue routes guard on
// RiskProfileReviewQueueEntry (see risk-profile-review-queue.controller.ts, step 1
// continued) so that reading a template never implies seeing what developers submitted.
//
// Every write resolves its target version server-side from `template.draftVersionId`, so
// no route here lets a client aim a write at a published version.
@ApiTags("Risk Profile Template")
@ApiBearerAuth()
// 404 for the whole controller when the Safeguards module is off (SAFEGUARDS_ENABLED=false).
@UseGuards(SafeguardsEnabledGuard)
@Controller("riskProfileTemplate")
export class RiskProfileTemplateController {
  constructor(
    private readonly templateService: RiskProfileTemplateService,
    private readonly itemService: RiskProfileItemService
  ) {}

  // ---------------------------------------------------------------- template

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, RiskProfileTemplate))
  @Post("query")
  query(@Body() query: QueryDto, @Request() req) {
    return this.templateService.query(query, req.abilityCondition);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, RiskProfileTemplate))
  @Get("get")
  get(@Query("templateId") templateId: string, @Query("versionId") versionId: string) {
    return this.templateService.get(templateId, versionId);
  }

  // Feeds the Create dialog and the "sectors without a template yet" footer on the list
  // page. One template per sector, so the two lists partition the sector vocabulary.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, RiskProfileTemplate))
  @Get("sectors/available")
  getAvailableSectors() {
    return this.templateService.getAvailableSectors();
  }

  // Feeds a project's safeguards register: the ACTIVE version of one sector's template, with
  // the risk-to-measure and risk-to-indicator links the form needs to suggest items per risk.
  //
  // Read by project developers and independent certifiers, not just the registry, which is why
  // it is guarded with Read rather than Manage - both roles already hold that grant. It returns
  // profileAvailable: false rather than 404 for a sector with no published library, because a
  // developer there must still be able to fill the step in by hand.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, RiskProfileTemplate))
  @Get("activeProfile")
  getActiveProfile(@Query("sector") sector: ProjectSectorEnum) {
    return this.templateService.getActiveProfile(sector);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Create, RiskProfileTemplate))
  @Post("create")
  create(@Body() dto: RiskProfileTemplateCreateDto, @Request() req) {
    return this.templateService.create(dto, req.user);
  }

  // ---------------------------------------------------------------- versions

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, RiskProfileTemplate))
  @Get("version/query")
  queryVersions(@Query("templateId") templateId: string) {
    return this.templateService.queryVersions(templateId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Create, RiskProfileTemplate))
  @Post("version/createDraft")
  createDraft(@Body() dto: RiskProfileTemplateIdDto, @Request() req) {
    return this.templateService.createDraft(dto.templateId, req.user);
  }

  // What the Publish dialog shows: added / edited / archived counts against the version
  // this draft would replace, plus the non-blocking coverage warnings.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, RiskProfileTemplate))
  @Get("version/diff")
  diff(
    @Query("versionId") versionId: string,
    @Query("baseVersionId") baseVersionId: string
  ) {
    return this.templateService.computeDiff(versionId, baseVersionId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, RiskProfileTemplate))
  @Get("version/publishPreview")
  publishPreview(
    @Query("templateId") templateId: string,
    @Query("versionId") versionId: string
  ) {
    return this.templateService.getPublishPreview(templateId, versionId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Update, RiskProfileTemplate))
  @Put("version/publish")
  publish(@Body() dto: RiskProfileVersionPublishDto, @Request() req) {
    return this.templateService.publish(dto, req.user);
  }

  // Hard-deletes the open draft and everything in it. Safe only because a Draft has never
  // been Active, so nothing can have pinned it; the service asserts that rather than
  // assuming it. There is deliberately no delete route for a template or a published
  // version, now or later.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Delete, RiskProfileTemplate))
  @Put("version/discardDraft")
  discardDraft(@Body() dto: RiskProfileTemplateIdDto, @Request() req) {
    return this.templateService.discardDraft(dto.templateId, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Update, RiskProfileTemplate))
  @Put("version/releaseNote")
  updateReleaseNote(@Body() dto: RiskProfileReleaseNoteDto, @Request() req) {
    return this.templateService.updateReleaseNote(dto, req.user);
  }

  // ---------------------------------------------------------------- items

  // One query route for all four kinds, with the kind as a path segment: the four tabs
  // differ only in which table they read, and the response shape is per-kind already.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, RiskProfileTemplate))
  @Post("item/:kind/query")
  queryItems(
    @Param("kind") kind: string,
    @Body() query: RiskProfileItemQueryDto,
    @Request() req
  ) {
    return this.itemService.query(kind, query, req.abilityCondition);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, RiskProfileTemplate))
  @Get("item/:kind/get")
  getItem(@Param("kind") kind: string, @Query("id") id: string) {
    return this.itemService.get(kind, id);
  }

  // Everything every dialog's pickers need, in one call: active activities, risks,
  // measures and indicators for one version.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, RiskProfileTemplate))
  @Get("item/options")
  getOptions(@Query("versionId") versionId: string) {
    return this.itemService.getOptions(versionId);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Create, RiskProfileTemplate))
  @Post("activity/create")
  createActivity(@Body() dto: RiskProfileActivityCreateDto, @Request() req) {
    return this.itemService.createActivity(dto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Update, RiskProfileTemplate))
  @Put("activity/update")
  updateActivity(@Body() dto: RiskProfileActivityUpdateDto, @Request() req) {
    return this.itemService.updateActivity(dto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Create, RiskProfileTemplate))
  @Post("risk/create")
  createRisk(@Body() dto: RiskProfileRiskCreateDto, @Request() req) {
    return this.itemService.createRisk(dto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Update, RiskProfileTemplate))
  @Put("risk/update")
  updateRisk(@Body() dto: RiskProfileRiskUpdateDto, @Request() req) {
    return this.itemService.updateRisk(dto, req.user);
  }

  // Full ordered-list replace rather than a per-row sortOrder patch, so the drag control
  // is idempotent and cannot leave gaps.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Update, RiskProfileTemplate))
  @Put("risk/indicatorOrder")
  setIndicatorOrder(@Body() dto: RiskProfileIndicatorOrderDto, @Request() req) {
    return this.itemService.setIndicatorOrder(dto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Create, RiskProfileTemplate))
  @Post("measure/create")
  createMeasure(@Body() dto: RiskProfileMeasureCreateDto, @Request() req) {
    return this.itemService.createMeasure(dto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Update, RiskProfileTemplate))
  @Put("measure/update")
  updateMeasure(@Body() dto: RiskProfileMeasureUpdateDto, @Request() req) {
    return this.itemService.updateMeasure(dto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Create, RiskProfileTemplate))
  @Post("indicator/create")
  createIndicator(@Body() dto: RiskProfileIndicatorCreateDto, @Request() req) {
    return this.itemService.createIndicator(dto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Update, RiskProfileTemplate))
  @Put("indicator/update")
  updateIndicator(@Body() dto: RiskProfileIndicatorUpdateDto, @Request() req) {
    return this.itemService.updateIndicator(dto, req.user);
  }

  // Archive, not delete: an item has to stay in the version so every published version
  // keeps reading as it was published. Un-archive is the undo behind the editor's "Show
  // archived" toggle, and is available for as long as the draft is open.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Update, RiskProfileTemplate))
  @Put("item/archive")
  archiveItem(@Body() dto: RiskProfileItemArchiveDto, @Request() req) {
    return this.itemService.archive(dto, req.user);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Update, RiskProfileTemplate))
  @Put("item/unarchive")
  unarchiveItem(@Body() dto: RiskProfileItemIdDto, @Request() req) {
    return this.itemService.unarchive(dto, req.user);
  }
}
