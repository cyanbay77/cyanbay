import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsArray, IsInt, IsOptional, IsString, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { BranchService } from './branch.service';

class ItemDto { @IsString() productId: string; @IsInt() @Min(0) qty: number; }
class SaleDto { @IsOptional() @IsString() customerId?: string; @IsArray() @ValidateNested({ each: true }) @Type(() => ItemDto) items: ItemDto[]; @IsInt() @Min(0) cash: number; @IsOptional() @IsString() clientId?: string; }
class RentDto { @IsString() customerId: string; @IsInt() @Min(1) qty: number; @IsOptional() @IsInt() @Min(0) cash?: number; }
class ReturnDto { @IsString() customerId: string; @IsInt() @Min(1) qty: number; }

@ApiTags('branch counter') @ApiBearerAuth()
@Controller('branch')
export class BranchController {
  constructor(private branch: BranchService) {}
  @Post('counter-sales') @Roles('BRANCH_REP') sale(@CurrentActor() a: Actor, @Body() d: SaleDto) { return this.branch.counterSale(a, d); }
  @Post('rentals') @Roles('BRANCH_REP') rent(@CurrentActor() a: Actor, @Body() d: RentDto) { return this.branch.rentOut(a, d as any); }
  @Post('rental-returns') @Roles('BRANCH_REP') ret(@CurrentActor() a: Actor, @Body() d: ReturnDto) { return this.branch.rentalReturn(a, d); }
}
