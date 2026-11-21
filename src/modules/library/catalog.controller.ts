import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiData } from '../../shared-kernel/http/index.js';
import { CatalogService } from './catalog.service.js';
import type { CatalogItem } from './exercise.mapper.js';
import { catalogItemResponse } from './schemas/responses.schema.js';

@ApiTags('library')
@Controller('catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  /** GET /v1/catalog/muscle-groups */
  @ApiOperation({ summary: 'Grupamentos musculares (chave e rótulo), na ordem de exibição' })
  @ApiData(200, 'Lista de grupamentos', z.array(catalogItemResponse))
  @Get('muscle-groups')
  muscleGroups(): Promise<CatalogItem[]> {
    return this.catalog.muscleGroups();
  }

  /** GET /v1/catalog/equipment */
  @ApiOperation({ summary: 'Equipamentos (chave e rótulo), na ordem de exibição' })
  @ApiData(200, 'Lista de equipamentos', z.array(catalogItemResponse))
  @Get('equipment')
  equipment(): Promise<CatalogItem[]> {
    return this.catalog.equipment();
  }
}
