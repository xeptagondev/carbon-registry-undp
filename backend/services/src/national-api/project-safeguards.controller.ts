import { Body, Controller, Get, Post, Query, Request, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { JwtAuthGuard } from "@app/shared/auth/guards/jwt-auth.guard";
import { SafeguardsEnabledGuard } from "@app/shared/auth/guards/safeguards-enabled.guard";
import { Action } from "@app/shared/casl/action.enum";
import { PoliciesGuardEx } from "@app/shared/casl/policy.guard";
import { ProjectSesRecord } from "@app/shared/entities/project.ses.record.entity";
import { ProjectSafeguardsQueryService } from "@app/shared/project-safeguards/project-safeguards-query.service";
import { ProjectSesRegisterQueryDto } from "@app/shared/dto/project.ses.register.query.dto";

// Reads of the project-side safeguards register. There is no write endpoint here on purpose: a
// register is only ever written as part of submitting a Monitoring or Verification Report, inside
// that submission's transaction, so a separate write route would be a way to put safeguards data
// in the register that no report accounts for.
@ApiTags("ProjectSafeguards")
@ApiBearerAuth()
// 404 for the whole controller when the Safeguards module is off (SAFEGUARDS_ENABLED=false).
@UseGuards(SafeguardsEnabledGuard)
@Controller("projectSafeguards")
export class ProjectSafeguardsController {
  constructor(private readonly queryService: ProjectSafeguardsQueryService) {}

  // The full nested register behind one report, which the Verification Report's safeguards step
  // opens read-only. Returns 200 with a null body when the report carried no register - see
  // getRecordByDocument on why that is not a 404.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, ProjectSesRecord, true))
  @Get("record")
  getRecord(
    @Query("sourceDocumentRefId") sourceDocumentRefId: number,
    @Request() req
  ) {
    return this.queryService.getRecord(sourceDocumentRefId, req.user);
  }

  // The register behind one activity's current monitoring cycle, found without the caller
  // naming a document. Reopening a Verification Report cannot rely on navigation state to say
  // which monitoring document it reviews - a refresh or a direct link loses that state - but
  // the verification document itself always carries its own activityId.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, ProjectSesRecord, true))
  @Get("forActivity")
  getRecordForActivity(
    @Query("activityId") activityId: number,
    @Request() req
  ) {
    return this.queryService.getRecordForActivity(Number(activityId), req.user);
  }

  // ------------------------------------------------------------------ Risk Register (step 3)

  // The Risk Register list page: one row per project, carrying its newest register. POST because
  // it takes a QueryDto - page, sort and filters - like every other list feed here.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, ProjectSesRecord, true))
  @Post("register/query")
  queryRegister(@Body() query: ProjectSesRegisterQueryDto, @Request() req) {
    return this.queryService.queryRegister(query, req.abilityCondition, req.user);
  }

  // Every register version one project has filed, newest first - the Risk Profile's version
  // dropdown. Superseded and returned revisions included: see listVersions.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, ProjectSesRecord, true))
  @Get("versions")
  listVersions(@Query("projectRefId") projectRefId: string, @Request() req) {
    return this.queryService.listVersions(projectRefId, req.user);
  }

  // One named version, expanded. By recordId rather than by document or cycle because the
  // dropdown offers superseded revisions, which no other read here can reach.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, ProjectSesRecord, true))
  @Get("recordById")
  getRecordById(@Query("recordId") recordId: string, @Request() req) {
    return this.queryService.getRecordById(recordId, req.user);
  }

  // The live register for a project: the newest revision of its latest monitoring cycle, or of
  // one named cycle.
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, PoliciesGuardEx(true, Action.Read, ProjectSesRecord, true))
  @Get("latest")
  async getLatest(
    @Request() req,
    @Query("projectRefId") projectRefId: string,
    @Query("cycleNumber") cycleNumber?: number
  ) {
    return this.queryService.getLatestForUser(
      projectRefId,
      cycleNumber === undefined ? undefined : Number(cycleNumber),
      req.user
    );
  }
}
