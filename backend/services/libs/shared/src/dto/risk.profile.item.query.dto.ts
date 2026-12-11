import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsUUID,
  Matches,
} from "class-validator";
import { QueryDto } from "./query.dto";
import { SesStandard } from "../enum/ses.standard.enum";

// Every item tab queries one version at a time. `versionId` is a real field rather than
// an `extendedProperties` entry so it is validated, documented in Swagger, and cannot be
// confused with a client-supplied filter.
export class RiskProfileItemQueryDto extends QueryDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  versionId: string;

  // Drives the editor's "Show archived" toggle. Archived items stay in the version
  // forever - they are what makes a published version readable as it was - so the
  // default is simply to hide them.
  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  includeArchived?: boolean;

  // Narrows the list to the items linked to one risk: the indicators suggested for it,
  // or the measures attached to it. The link lives in its own table, so unlike unit or
  // type it cannot be expressed as a filter on the row - the service turns it into an
  // EXISTS over that table. Indicators and measures only; any other kind is a bad
  // request rather than a silently ignored filter.
  //
  // Item codes are short and alphanumeric (A1, R01, SES12). Matched rather than merely
  // typed as a string because a code is also what the service compares against.
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[A-Za-z0-9]{1,16}$/)
  linkedRiskCode?: string;

  // Narrows the list to the items belonging to one activity. How an item reaches an
  // activity depends on the kind, so the service, not this DTO, decides what the filter
  // means: a risk names its activity on the row, while a measure gets there only through
  // the risks it addresses. Risks and measures only.
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[A-Za-z0-9]{1,16}$/)
  linkedActivityCode?: string;

  // Narrows the risks list to those tagged with one of the UNDP SES standards. A risk
  // carries an array of them, so this is a membership test rather than a column
  // comparison and cannot go through the generic filter builder. Risks only.
  @ApiPropertyOptional({ enum: SesStandard })
  @IsOptional()
  @IsEnum(SesStandard)
  sesStandard?: SesStandard;
}
