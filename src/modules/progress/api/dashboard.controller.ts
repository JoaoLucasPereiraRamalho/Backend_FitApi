import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import { ApiData } from '../../../shared-kernel/http/index.js';
import { GetDashboardQuery, type DashboardView } from '../application/get-dashboard.query.js';
import { dashboardResponse } from './schemas/responses.schema.js';

@ApiTags('progress')
@Roles('TRAINER')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: GetDashboardQuery) {}

  /** GET /v1/dashboard */
  @ApiOperation({ summary: 'Painel do treinador: cartões, alertas, agenda e atividades recentes' })
  @ApiData(200, 'Painel da carteira', dashboardResponse)
  @Get()
  get(@CurrentUser() user: AuthenticatedUser): Promise<DashboardView> {
    return this.dashboard.execute(user.id);
  }
}
