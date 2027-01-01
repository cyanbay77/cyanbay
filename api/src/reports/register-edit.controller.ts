import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsOptional, IsString, Min, ValidateIf, ValidateNested } from 'class-validator';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { RegisterEditService } from './register-edit.service';

class ItemDto {
  @IsString() productId: string;
  @IsInt() @Min(0) qty: number;
  @IsOptional() @IsInt() @Min(0) cost?: number;
}
class LineDto {
  @IsString() account: string;
  @IsOptional() @IsInt() @Min(0) debit?: number;
  @IsOptional() @IsInt() @Min(0) credit?: number;
}
class EditDto {
  @IsOptional() @IsString() reason?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ItemDto) items?: ItemDto[];
  @IsOptional() @IsInt() @Min(0) empties19?: number;
  @IsOptional() @IsInt() @Min(0) cash?: number;
  @IsOptional() @IsInt() @Min(0) depositPart?: number;
  @ValidateIf((_, v) => v != null) @IsString() customerId?: string | null;
  @IsOptional() @IsInt() amount?: number;
  @IsOptional() @IsInt() @Min(0) bill?: number;
  @IsOptional() @IsString() category?: string;
  @IsOptional() @IsString() note?: string;
  @IsOptional() @IsString() reference?: string;
  @IsOptional() @IsString() tid?: string;
  @IsOptional() @IsInt() qty?: number;
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() paidFrom?: string;
  @IsOptional() @IsIn(['in', 'out']) dir?: 'in' | 'out';
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => LineDto) lines?: LineDto[];
}

/** Owner corrections of Register entries. The admin keeps the existing delivery correction on Rider activity. */
@ApiTags('management') @ApiBearerAuth()
@Controller()
export class RegisterEditController {
  constructor(private edits: RegisterEditService) {}

  @Get('register/:id/edit') @Roles('OWNER')
  form(@Param('id', ParseUUIDPipe) id: string) { return this.edits.form(id); }

  @Post('register/:id/preview') @Roles('OWNER')
  preview(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() d: EditDto) { return this.edits.preview(a, id, d); }

  @Patch('register/:id') @Roles('OWNER')
  save(@CurrentActor() a: Actor, @Param('id', ParseUUIDPipe) id: string, @Body() d: EditDto) { return this.edits.save(a, id, d); }
}
