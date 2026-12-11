import { ApiProperty } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  IsArray,
  IsNotEmpty,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";

// Archiving is the only way content leaves a template, and the reason is shown in the
// publish diff and in the project-side history, so it is mandatory rather than optional.
export class RiskProfileItemArchiveDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  id: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(500)
  reason: string;

  @ApiProperty({ enum: ["activity", "risk", "measure", "indicator"] })
  @IsNotEmpty()
  @IsString()
  kind: string;
}

export class RiskProfileItemIdDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  id: string;

  @ApiProperty({ enum: ["activity", "risk", "measure", "indicator"] })
  @IsNotEmpty()
  @IsString()
  kind: string;
}

// The drag-reorder control submits the whole ordered list, not one moved row: per-row
// sortOrder patches race each other and leave gaps, and a full replace is idempotent.
export class RiskProfileIndicatorOrderDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  riskId: string;

  @ApiProperty({ example: ["SES2", "SES1", "SES5"] })
  @IsArray()
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @ArrayMaxSize(100)
  indicatorCodes: string[];
}
