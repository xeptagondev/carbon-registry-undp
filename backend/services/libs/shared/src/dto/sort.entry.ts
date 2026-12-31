import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
} from "class-validator";
import { SORT_KEY_PATTERN } from "../util/sql-identifier";

// Sort keys become ORDER BY identifiers and cannot be bound, so only
// identifier shapes are accepted (see sql-identifier.ts).
export const SORT_ORDERS = ["ASC", "DESC", "asc", "desc"];

export class SortEntry {
  @IsNotEmpty()
  @IsString()
  @Matches(SORT_KEY_PATTERN, { message: "sort.key must be a column name" })
  @ApiProperty()
  key: string;

  @IsNotEmpty()
  @IsIn(SORT_ORDERS, { message: "sort.order must be ASC or DESC" })
  @ApiProperty({ enum: ["ASC", "DESC"] })
  // Typed any because callers pass it straight to TypeORM orderBy;
  // @IsIn above restricts the value.
  order: any;

  @IsOptional()
  @IsBoolean()
  @ApiPropertyOptional()
  nullFirst?: boolean;
}
