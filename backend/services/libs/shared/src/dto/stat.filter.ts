import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsBoolean, IsInt, IsOptional, Min } from "class-validator";

export class StatFilter {

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  onlyMine?: boolean;

  // Epoch milliseconds, used in analytics SQL.
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  startTime?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  endTime?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  timeGroup?: boolean;
}
