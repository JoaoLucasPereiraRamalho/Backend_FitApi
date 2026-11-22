import { Injectable } from '@nestjs/common';
import type { TransactionContext } from '../../../platform/database/index.js';
import type { MesocycleRepository } from '../application/ports/mesocycle.repository.js';
import type { Mesocycle, MesocycleStatus } from '../domain/mesocycle.js';
import { mesocycleTree, toDomain, toRootRow, toTreeRows } from './mappers/mesocycle.mapper.js';

@Injectable()
export class PrismaMesocycleRepository implements MesocycleRepository {
  async findById(tx: TransactionContext, id: string): Promise<Mesocycle | null> {
    const row = await tx.mesocycle.findUnique({ where: { id }, include: mesocycleTree });
    return row ? toDomain(row) : null;
  }

  async listActiveOf(
    tx: TransactionContext,
    studentIds: string[],
  ): Promise<{ id: string; studentId: string; name: string; endsOn: string | null }[]> {
    const rows = await tx.mesocycle.findMany({
      where: { studentId: { in: studentIds }, status: 'ACTIVE' },
      select: { id: true, studentId: true, name: true, endsOn: true },
    });
    return rows.map((row) => ({
      ...row,
      endsOn: row.endsOn ? row.endsOn.toISOString().slice(0, 10) : null,
    }));
  }

  async sessionNames(tx: TransactionContext, ids: string[]): Promise<Map<string, string>> {
    const rows = await tx.prescribedSession.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true },
    });
    return new Map(rows.map((row) => [row.id, row.name]));
  }

  async findByPrescribedSessionId(
    tx: TransactionContext,
    prescribedSessionId: string,
  ): Promise<Mesocycle | null> {
    const row = await tx.mesocycle.findFirst({
      where: { sessions: { some: { id: prescribedSessionId } } },
      include: mesocycleTree,
    });
    return row ? toDomain(row) : null;
  }

  async findByIdForUpdate(tx: TransactionContext, id: string): Promise<Mesocycle | null> {
    await tx.$queryRaw`SELECT id FROM mesocycles WHERE id = ${id}::uuid FOR UPDATE`;
    return this.findById(tx, id);
  }

  async listForStudent(
    tx: TransactionContext,
    studentId: string,
    status?: MesocycleStatus,
  ): Promise<Mesocycle[]> {
    const rows = await tx.mesocycle.findMany({
      where: { studentId, ...(status && { status }) },
      include: mesocycleTree,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(toDomain);
  }

  async findActiveForStudent(tx: TransactionContext, studentId: string): Promise<Mesocycle | null> {
    // Trava a linha ativa: duas ativações para o mesmo aluno passam uma de cada vez, e o índice
    // parcial mesocycles_one_active_per_student segura o caso em que ainda não havia ativa.
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM mesocycles WHERE student_id = ${studentId}::uuid AND status = 'ACTIVE' FOR UPDATE`;
    const id = locked[0]?.id;
    return id ? this.findById(tx, id) : null;
  }

  async save(tx: TransactionContext, mesocycle: Mesocycle): Promise<void> {
    const root = toRootRow(mesocycle);
    const { id: _id, ...changes } = root;
    await tx.mesocycle.upsert({ where: { id: root.id }, create: root, update: changes });
    if (mesocycle.status !== 'DRAFT') return;
    const tree = toTreeRows(mesocycle);
    await tx.prescribedSession.deleteMany({ where: { mesocycleId: root.id } });
    if (tree.sessions.length > 0) await tx.prescribedSession.createMany({ data: tree.sessions });
    if (tree.items.length > 0) await tx.prescribedItem.createMany({ data: tree.items });
  }

  async delete(tx: TransactionContext, id: string): Promise<void> {
    await tx.mesocycle.delete({ where: { id } });
  }

  async activeUsingExercise(
    tx: TransactionContext,
    exerciseId: string,
  ): Promise<{ mesocycleId: string; mesocycleName: string; studentId: string }[]> {
    const rows = await tx.mesocycle.findMany({
      where: { status: 'ACTIVE', sessions: { some: { items: { some: { exerciseId } } } } },
      select: { id: true, name: true, studentId: true },
    });
    return rows.map((row) => ({
      mesocycleId: row.id,
      mesocycleName: row.name,
      studentId: row.studentId,
    }));
  }
}
