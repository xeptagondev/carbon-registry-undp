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
  IsNotEmptyObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  registerDecorator,
  ValidateNested,
  ValidationOptions,
} from "class-validator";

import { SesStandard } from "../enum/ses.standard.enum";
import { RiskIndicatorType, RiskIndicatorUnit } from "../enum/risk.indicator.enum";

// Create DTOs name the TEMPLATE, never a version: the service resolves the target version
// from `template.draftVersionId`, which is what makes "a published version cannot be
// edited" structural rather than a rule every endpoint has to remember. A client cannot
// aim a write at a published version because it has no way to name one.
//
// Description caps, mirrored in the editor dialog (addEditItem.tsx). An activity's description
// is the detail behind its short name; a risk, measure or indicator IS its description, read
// as one line in every list and picker, so it is held shorter. Declared per kind below rather
// than on the shared bases, which keep only the rules every kind shares.
export const ACTIVITY_DESCRIPTION_MAX_LENGTH = 500;
export const ITEM_DESCRIPTION_MAX_LENGTH = 200;

// No DTO here carries `code`. Codes are allocated server-side from the template's
// per-kind high-water mark and are never rewritten, so that R02 in V7 is still R02 in V8.

class RiskProfileItemCreateBase {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  templateId: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  description: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

class RiskProfileItemUpdateBase {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  id: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  description: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

// ----------------------------------------------------------------- activity

// An activity is the one kind carrying a short `name` beside its description: it is what
// every list and picker shows, so it is capped shorter than its description.
// The field lives here rather than on the shared base so the measure DTOs below - which are
// otherwise the same shape - do not silently inherit it.
export class RiskProfileActivityCreateDto extends RiskProfileItemCreateBase {
  // Redeclared only to add the cap; the base rules (required, string) still apply.
  @MaxLength(ACTIVITY_DESCRIPTION_MAX_LENGTH)
  description: string;

  @ApiProperty({ example: "Project preparation" })
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  name: string;
}

export class RiskProfileActivityUpdateDto extends RiskProfileItemUpdateBase {
  // Redeclared only to add the cap; the base rules (required, string) still apply.
  @MaxLength(ACTIVITY_DESCRIPTION_MAX_LENGTH)
  description: string;

  @ApiProperty({ example: "Project preparation" })
  @IsNotEmpty()
  @IsString()
  @MaxLength(200)
  name: string;
}

// ----------------------------------------------------------------- measure

// The risks a measure is attached to. The link is stored per risk, so this is the same
// data the risk dialog edits from the other side. Omitted on update means "leave the
// links alone"; an empty array means "detach it from every risk".
export class RiskProfileMeasureCreateDto extends RiskProfileItemCreateBase {
  // Redeclared only to add the cap; the base rules (required, string) still apply.
  @MaxLength(ITEM_DESCRIPTION_MAX_LENGTH)
  description: string;

  // Risks this measure is attached to.
  @ApiPropertyOptional({ example: ["R01", "R03"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  riskCodes?: string[];
}
export class RiskProfileMeasureUpdateDto extends RiskProfileItemUpdateBase {
  // Redeclared only to add the cap; the base rules (required, string) still apply.
  @MaxLength(ITEM_DESCRIPTION_MAX_LENGTH)
  description: string;

  // Risks this measure is attached to; omitted leaves the links alone.
  @ApiPropertyOptional({ example: ["R01", "R03"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  riskCodes?: string[];
}

// ----------------------------------------------------------------- risk

// A risk belongs to exactly one activity and carries at least one SES standard; both are
// referenced by code within the same version, and both are checked against the draft's
// own rows before the write lands.
export class RiskProfileRiskCreateDto extends RiskProfileItemCreateBase {
  // Redeclared only to add the cap; the base rules (required, string) still apply.
  @MaxLength(ITEM_DESCRIPTION_MAX_LENGTH)
  description: string;

  @ApiProperty({ example: "A1" })
  @IsNotEmpty()
  @IsString()
  activityCode: string;

  @ApiProperty({ enum: SesStandard, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsEnum(SesStandard, { each: true })
  sesStandards: SesStandard[];

  @ApiPropertyOptional({ example: ["M01", "M04"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  measureCodes?: string[];

  // Order matters here and is stored on the link table's sortOrder - the array position
  // is the order the registry dragged the indicators into.
  @ApiPropertyOptional({ example: ["SES1", "SES3"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  indicatorCodes?: string[];
}

export class RiskProfileRiskUpdateDto extends RiskProfileItemUpdateBase {
  // Redeclared only to add the cap; the base rules (required, string) still apply.
  @MaxLength(ITEM_DESCRIPTION_MAX_LENGTH)
  description: string;

  @ApiProperty({ example: "A1" })
  @IsNotEmpty()
  @IsString()
  activityCode: string;

  @ApiProperty({ enum: SesStandard, isArray: true })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsEnum(SesStandard, { each: true })
  sesStandards: SesStandard[];

  // Omitted means "leave the links alone"; an empty array means "remove them all".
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
}

// ----------------------------------------------------------------- indicator

// A property-level validator so "needsWork required for progressive, forbidden for
// pass_fail" can read the sibling `type` field without a second pass over the object.
// Applied to `criteria` on the indicator DTOs below, not to RiskProfileIndicatorCriteriaDto
// itself, since that class has no sibling `type` to check against.
function MatchesIndicatorType(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: "matchesIndicatorType",
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(criteria: RiskProfileIndicatorCriteriaDto | undefined, args) {
          const type = (args.object as { type?: RiskIndicatorType }).type;
          const hasNeedsWork = Boolean(criteria?.needsWork);
          // A progressive indicator is defined by its middle band, so it must carry one.
          // A pass_fail one MAY carry it - registries use it as guidance on what partial
          // progress looks like even where the score itself is binary.
          if (type === RiskIndicatorType.PROGRESSIVE) return hasNeedsWork;
          return true; // an invalid/missing type is reported by @IsEnum on `type` itself
        },
        defaultMessage() {
          return "needsWork is required for a progressive indicator";
        },
      },
    });
  };
}

// The scoring bands for one indicator. `needsWork` is required for a `progressive`
// indicator and optional for a `pass_fail` one - enforced via @MatchesIndicatorType() on
// the indicator DTOs' `criteria` field below, not here, since this class has no sibling
// `type` to check against.
export class RiskProfileIndicatorCriteriaDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  fail: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  needsWork?: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  pass: string;
}


// `target` is deliberately free text, not a number: real templates carry "100%", "Zero",
// and "Set by project" alongside numeric targets.
export class RiskProfileIndicatorCreateDto extends RiskProfileItemCreateBase {
  // Redeclared only to add the cap; the base rules (required, string) still apply.
  @MaxLength(ITEM_DESCRIPTION_MAX_LENGTH)
  description: string;

  @ApiProperty({ enum: RiskIndicatorUnit })
  @IsNotEmpty()
  @IsEnum(RiskIndicatorUnit)
  unit: RiskIndicatorUnit;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  target?: string;

  @ApiPropertyOptional({ example: ["Field visit", "Grievance log"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  @ArrayMaxSize(20)
  meansOfVerification?: string[];

  @ApiProperty({ enum: RiskIndicatorType })
  @IsNotEmpty()
  @IsEnum(RiskIndicatorType)
  type: RiskIndicatorType;

  @ApiProperty({ type: RiskProfileIndicatorCriteriaDto })
  @IsNotEmptyObject()
  @ValidateNested()
  @Type(() => RiskProfileIndicatorCriteriaDto)
  @MatchesIndicatorType()
  criteria: RiskProfileIndicatorCriteriaDto;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  sexDisaggregated?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  dataSourceHint?: string;

  // Risks this indicator is suggested for.
  @ApiPropertyOptional({ example: ["R01", "R03"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  riskCodes?: string[];
}

export class RiskProfileIndicatorUpdateDto extends RiskProfileItemUpdateBase {
  // Redeclared only to add the cap; the base rules (required, string) still apply.
  @MaxLength(ITEM_DESCRIPTION_MAX_LENGTH)
  description: string;

  @ApiProperty({ enum: RiskIndicatorUnit })
  @IsNotEmpty()
  @IsEnum(RiskIndicatorUnit)
  unit: RiskIndicatorUnit;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  target?: string;

  @ApiPropertyOptional({ example: ["Field visit", "Grievance log"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(500, { each: true })
  @ArrayMaxSize(20)
  meansOfVerification?: string[];

  @ApiProperty({ enum: RiskIndicatorType })
  @IsNotEmpty()
  @IsEnum(RiskIndicatorType)
  type: RiskIndicatorType;

  @ApiProperty({ type: RiskProfileIndicatorCriteriaDto })
  @IsNotEmptyObject()
  @ValidateNested()
  @Type(() => RiskProfileIndicatorCriteriaDto)
  @MatchesIndicatorType()
  criteria: RiskProfileIndicatorCriteriaDto;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  sexDisaggregated?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  dataSourceHint?: string;

  // Risks this indicator is suggested for; omitted leaves the links alone.
  @ApiPropertyOptional({ example: ["R01", "R03"] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @ArrayMaxSize(100)
  riskCodes?: string[];
}
