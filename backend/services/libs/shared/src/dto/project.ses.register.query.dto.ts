import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsArray, IsEnum, IsOptional, IsString, MaxLength } from "class-validator";

import { QueryDto } from "./query.dto";
import { OverallRiskCategory } from "../enum/overall.risk.category.enum";
import { ProjectSectorEnum } from "../enum/project.sector.enum";

// The Risk Register list page's query.
//
// The three filters are real fields rather than generic filterAnd entries for the same reason
// RiskProfileItemQueryDto's are: they are validated, they appear in Swagger, and two of them
// cannot be expressed as a column comparison anyway - the category filter is a set membership
// and the search is a case-insensitive match the generic builder does not offer.
export class ProjectSesRegisterQueryDto extends QueryDto {
  // The register's four significance checkboxes, as a set. Absent or empty means no filter:
  // clearing every box shows everything rather than nothing, which is what the "All" box does.
  @ApiPropertyOptional({ enum: OverallRiskCategory, isArray: true })
  @IsOptional()
  @IsArray()
  @IsEnum(OverallRiskCategory, { each: true })
  categories?: OverallRiskCategory[];

  // Matched against the project's name, case-insensitively. Bounded so a filter cannot be used
  // to push a pathological pattern at the database.
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ enum: ProjectSectorEnum })
  @IsOptional()
  @IsEnum(ProjectSectorEnum)
  sector?: ProjectSectorEnum;
}
