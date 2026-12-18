import { ApiProperty } from "@nestjs/swagger";
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString } from "class-validator";

// The project list asks for the safeguards risk columns of the page it is showing, by refId -
// the same shape as CadTrustProjectStatusRequestDto, and capped the same way.
const MAX_IDS = 500;

export class SesRiskByProjectRequestDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_IDS)
  @IsString({ each: true })
  refIds: string[];
}
