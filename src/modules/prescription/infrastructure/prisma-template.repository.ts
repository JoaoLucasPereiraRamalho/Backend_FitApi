import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { TemplateRepository } from '../application/ports/template.repository.js';
import type { Template } from '../domain/template.js';
import { toDomain, toRow } from './mappers/template.mapper.js';

@Injectable()
export class PrismaTemplateRepository implements TemplateRepository {
  async findById(tx: TransactionContext, id: string): Promise<Template | null> {
    const row = await tx.template.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async listForOwner(tx: TransactionContext, ownerId: string): Promise<Template[]> {
    const rows = await tx.template.findMany({
      where: { trainerId: ownerId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toDomain);
  }

  async save(tx: TransactionContext, template: Template): Promise<void> {
    const { id, ...changes } = toRow(template);
    await tx.template.upsert({ where: { id }, create: { id, ...changes }, update: changes });
  }

  async delete(tx: TransactionContext, id: string): Promise<void> {
    await tx.template.delete({ where: { id } });
  }
}
