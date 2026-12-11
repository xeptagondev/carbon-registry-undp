import { ApiProperty } from "@nestjs/swagger";
import { IsEnum, IsNotEmpty } from "class-validator";
import { ProjectSectorEnum } from "../enum/project.sector.enum";

export class RiskProfileTemplateCreateDto {
  // One template per sector; a sector that already has one is rejected.
  @ApiProperty({ enum: ProjectSectorEnum })
  @IsNotEmpty()
  @IsEnum(ProjectSectorEnum)
  sector: ProjectSectorEnum;
}
