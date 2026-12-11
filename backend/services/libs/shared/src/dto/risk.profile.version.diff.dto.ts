import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { RiskProfileItemType } from "../enum/risk.profile.enum";

// What changed between a draft and the version it will replace. Drives the Publish
// dialog's "+1 risk added / ~1 measure edited / -1 risk archived" summary, and is stored
// alongside the ledger record at publish so the change is auditable after the fact.

export class RiskProfileDiffEntryDto {
  @ApiProperty({ enum: RiskProfileItemType })
  itemType: RiskProfileItemType;

  @ApiProperty()
  code: string;

  // Activities only - the other three kinds are named by their description alone.
  @ApiPropertyOptional()
  name?: string;

  @ApiProperty()
  description: string;

  // Populated on edited entries only: the field names that differ, e.g.
  // ["description", "sesStandards", "measureCodes"].
  @ApiPropertyOptional({ type: [String] })
  changedFields?: string[];

  @ApiPropertyOptional()
  archiveReason?: string;
}

// A condition that should not block publishing but that the registry ought to see first -
// e.g. an activity left with no active risks, or a risk with no management measure.
export class RiskProfileDiffWarningDto {
  @ApiProperty()
  code: string;

  @ApiProperty({ type: [String] })
  args: string[];
}

export class RiskProfileVersionDiffDto {
  @ApiProperty()
  templateId: string;

  @ApiProperty()
  sector: string;

  @ApiProperty()
  versionId: string;

  @ApiProperty()
  versionNumber: number;

  // The version being compared against - the active one unless asked otherwise. Null when
  // the draft is V1, in which case every item counts as added.
  @ApiPropertyOptional()
  baseVersionId?: string;

  @ApiPropertyOptional()
  baseVersionNumber?: number;

  // Per-item-type counts, keyed like "riskAdded", "measureEdited", "riskArchived". Only
  // non-zero entries are present.
  @ApiProperty()
  summary: Record<string, number>;

  @ApiProperty({ type: [RiskProfileDiffEntryDto] })
  added: RiskProfileDiffEntryDto[];

  @ApiProperty({ type: [RiskProfileDiffEntryDto] })
  edited: RiskProfileDiffEntryDto[];

  @ApiProperty({ type: [RiskProfileDiffEntryDto] })
  archived: RiskProfileDiffEntryDto[];

  @ApiProperty({ type: [RiskProfileDiffWarningDto] })
  warnings: RiskProfileDiffWarningDto[];

  // True when nothing differs - publishing is refused in that case so an accidental click
  // cannot inflate the version number.
  @ApiProperty()
  isEmpty: boolean;
}
