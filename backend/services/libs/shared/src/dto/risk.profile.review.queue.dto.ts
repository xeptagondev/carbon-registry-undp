import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from "class-validator";

import { ProjectSectorEnum } from "../enum/project.sector.enum";
import {
  RiskProfileItemType,
  RiskProfileSourceReportType,
} from "../enum/risk.profile.enum";
import { RiskIndicatorType, RiskIndicatorUnit } from "../enum/risk.indicator.enum";
import { SesStandard } from "../enum/ses.standard.enum";
import { RiskProfileIndicatorCriteriaDto } from "./risk.profile.item.write.dto";
import { QueryDto } from "./query.dto";

export class RiskProfileReviewQueueQueryDto extends QueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  templateId?: string;

  // The tab defaults to the pending work; the filter bar can widen it to the decided
  // entries, which are kept as the audit trail of what the registry did with each one.
  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  pendingOnly?: boolean;
}

// What step 2's report-submit path will hand to enqueue(). There is deliberately no HTTP
// route for this: entries are raised by the project-side risk register inside its own
// transaction, never posted by a client.
export class RiskProfileReviewQueueEnqueueDto {
  @ApiProperty({ enum: ProjectSectorEnum })
  @IsNotEmpty()
  @IsEnum(ProjectSectorEnum)
  sector: ProjectSectorEnum;

  @ApiProperty({ enum: RiskProfileItemType })
  @IsNotEmpty()
  @IsEnum(RiskProfileItemType)
  itemType: RiskProfileItemType;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(2000)
  submittedText: string;

  @ApiPropertyOptional({ enum: RiskIndicatorUnit })
  @IsOptional()
  @IsEnum(RiskIndicatorUnit)
  submittedUnit?: RiskIndicatorUnit;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  submittedTarget?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(20)
  submittedMeansOfVerification?: string[];

  // Only arrives when itemType is RISK: the standards the developer chose for their own risk.
  @ApiPropertyOptional({ enum: SesStandard, isArray: true })
  @IsOptional()
  @IsArray()
  @IsEnum(SesStandard, { each: true })
  @ArrayMaxSize(20)
  submittedSesStandards?: string[];

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  projectRefId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  projectName?: string;

  @ApiProperty({ enum: RiskProfileSourceReportType })
  @IsNotEmpty()
  @IsEnum(RiskProfileSourceReportType)
  reportType: RiskProfileSourceReportType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reportVersion?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reportId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  pinnedVersionId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  pinnedVersionNumber?: number;

  @ApiPropertyOptional({ enum: RiskProfileItemType })
  @IsOptional()
  @IsEnum(RiskProfileItemType)
  linkedToType?: RiskProfileItemType;

  @ApiPropertyOptional({ example: ["R02"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  linkedToCodes?: string[];

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  submittedBy: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  submittedByCompanyId?: number;

  // The producer's idempotency key: something stable per report field, so that re-saving a
  // PDD does not queue the same sentence again. enqueue() treats a repeat as success.
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  sourceKey?: string;
}

// The registry's decision to fold an entry into the open draft. The description is
// editable here on purpose: the registry rewords a developer's sentence for the library,
// while the developer's own report keeps what they typed.
export class RiskProfileReviewAddDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  entryId: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(2000)
  description: string;

  // Required when adding an activity: the short label every list and picker shows. Only an
  // activity carries one - the measure and indicator DTOs deliberately do not - so it is
  // optional here and required by the service for that one item type.
  @ApiPropertyOptional({ example: "Project preparation" })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  // Required when adding a risk: its owning activity.
  @ApiPropertyOptional({ example: "A1" })
  @IsOptional()
  @IsString()
  activityCode?: string;

  // A risk's suggested measures and indicators, exactly as the ordinary add form offers
  // them. The queue entry never carries these - a developer's "Other" is one sentence - so
  // they are the reviewer's to pick while the entry is being added to the draft.
  @ApiPropertyOptional({ example: ["M01", "M04"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  measureCodes?: string[];

  @ApiPropertyOptional({ example: ["SES1", "SES3"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  indicatorCodes?: string[];

  @ApiPropertyOptional({ enum: Object, isArray: true })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  sesStandards?: string[];

  @ApiPropertyOptional({ enum: RiskIndicatorUnit })
  @IsOptional()
  @IsEnum(RiskIndicatorUnit)
  unit?: RiskIndicatorUnit;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  target?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(20)
  meansOfVerification?: string[];

  // The four fields below complete an indicator's rubric. The queue entry never carries
  // them - a developer's "Other" submission is just a sentence - so the reviewer supplies
  // them here, and the service requires all four when itemType is INDICATOR.
  @ApiPropertyOptional({ enum: RiskIndicatorType })
  @IsOptional()
  @IsEnum(RiskIndicatorType)
  type?: RiskIndicatorType;

  @ApiPropertyOptional({ type: RiskProfileIndicatorCriteriaDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => RiskProfileIndicatorCriteriaDto)
  criteria?: RiskProfileIndicatorCriteriaDto;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  sexDisaggregated?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  dataSourceHint?: string;

  // Which risks the new measure or indicator should hang off. Defaults to the entry's own
  // linkedToCodes when omitted, which is the common case.
  @ApiPropertyOptional({ example: ["R02"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  linkToRiskCodes?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reviewNote?: string;
}

export class RiskProfileReviewRejectDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  entryId: string;

  // Shared with the submitter, so it is required rather than optional.
  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(2000)
  rejectReason: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reviewNote?: string;
}
