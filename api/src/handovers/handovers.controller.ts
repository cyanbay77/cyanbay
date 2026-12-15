import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { CurrentActor, Roles } from '../common/decorators';
import { Actor } from '../common/auth.types';
import { HandoversService } from './handovers.service';

class CreateDto { @IsString() toUserId: string; @IsInt() @Min(1) amount: number; @IsOptional() @IsString() note?: string; @IsOptional() @IsString() clientId?: string; }
class RejectDto { @IsString() @MinLength(5) reason: string; }

@ApiTags('handovers') @ApiBearerAuth()
@Controller('handovers')
export class HandoversController {
  constructor(private handovers: HandoversService) {}
  /** People this user can hand cash to (riders and reps: admin and owner; admin: owner). */
  @Get('receivers') @Roles('RIDER', 'BRANCH_REP', 'ADMIN') receivers(@CurrentActor() a: Actor) { return this.handovers.receivers(a); }
  @Post() @Roles('RIDER', 'BRANCH_REP', 'ADMIN') create(@CurrentActor() a: Actor, @Body() d: CreateDto) { return this.handovers.create(a, d); }
  @Get() @Roles('RIDER', 'BRANCH_REP', 'ADMIN', 'OWNER') list(@CurrentActor() a: Actor, @Query('status') status?: string) { return this.handovers.list(a, { status }); }
  @Post(':id/accept') @Roles('ADMIN', 'OWNER') accept(@CurrentActor() a: Actor, @Param('id') id: string) { return this.handovers.accept(a, id); }
  @Post(':id/reject') @Roles('ADMIN', 'OWNER') reject(@CurrentActor() a: Actor, @Param('id') id: string, @Body() d: RejectDto) { return this.handovers.reject(a, id, d.reason); }
  @Post(':id/cancel') @Roles('RIDER', 'BRANCH_REP', 'ADMIN') cancel(@CurrentActor() a: Actor, @Param('id') id: string) { return this.handovers.cancel(a, id); }
}

