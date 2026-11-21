import { Injectable } from '@nestjs/common';
import { UnitOfWork } from '../../platform/database/index.js';
import type { CatalogItem } from './exercise.mapper.js';
import { CatalogRepository } from './catalog.repository.js';

@Injectable()
export class CatalogService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly catalogs: CatalogRepository,
  ) {}

  async muscleGroups(): Promise<CatalogItem[]> {
    const rows = await this.uow.run((tx) => this.catalogs.muscleGroups(tx));
    return rows.map(({ key, label }) => ({ key, label }));
  }

  async equipment(): Promise<CatalogItem[]> {
    const rows = await this.uow.run((tx) => this.catalogs.equipment(tx));
    return rows.map(({ key, label }) => ({ key, label }));
  }
}
