import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Roles } from '../common/decorators';
import { AuditService } from './audit.service';

@ApiTags('audit') @ApiBearerAuth()
@Controller('audit')
export class AuditController {
  constructor(private audit: AuditService) {}
  @Get() @Roles('OWNER', 'ADMIN')
  list(@Query('from') from?: string, @Query('to') to?: string, @Query('take') take?: string) {
    return this.audit.list({ from, to, take: take ? Number(take) : undefined });
  }
}
