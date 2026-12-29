import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPhoneNumber,
  IsString,
} from "class-validator";
import { Role } from "../casl/role.enum";

export class UserUpdateDto {
  @IsNotEmpty()
  @IsNumber()
  @ApiProperty()
  id: number;

  @IsNotEmpty()
  @IsString()
  @IsOptional()
  @ApiProperty()
  name: string;

  @IsString()
  @IsOptional()
  @IsPhoneNumber(null)
  @ApiPropertyOptional()
  phoneNo: string;

  // Sent only when the caller may change them. UserService.update re-checks
  // with CASL and never writes any other field from the body.
  @IsOptional()
  @IsEnum(Role)
  @ApiPropertyOptional({ enum: Role })
  role?: Role;

  @IsOptional()
  @IsEmail()
  @ApiPropertyOptional()
  email?: string;
}
