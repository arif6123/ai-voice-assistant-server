import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { UserRole } from '../generated/prisma/enums.js';
import { AdminService } from './admin.service.js';

class UpdateTenantStatusDto {
  @IsBoolean()
  isActive!: boolean;
}

@ApiTags('Admin')
@Controller('api/admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@ApiBearerAuth()
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('tenants')
  @ApiOperation({ summary: 'List all company tenants with real usage counts' })
  async listTenants() {
    const tenants = await this.adminService.listTenants();
    return { tenants };
  }

  @Patch('tenants/:id/status')
  @ApiOperation({ summary: 'Suspend or reactivate a company tenant' })
  setStatus(@Param('id') id: string, @Body() dto: UpdateTenantStatusDto) {
    return this.adminService.setTenantStatus(id, dto.isActive);
  }
}
