import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from "class-validator";

export class RiskProfileVersionPublishDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  versionId: string;

  // Free-text "what changed and why", stored on the version and shown in its history.
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  releaseNote?: string;
}

export class RiskProfileTemplateIdDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  templateId: string;
}

export class RiskProfileReleaseNoteDto {
  @ApiProperty()
  @IsNotEmpty()
  @IsUUID()
  versionId: string;

  @ApiProperty()
  @IsNotEmpty()
  @IsString()
  @MaxLength(2000)
  releaseNote: string;
}
