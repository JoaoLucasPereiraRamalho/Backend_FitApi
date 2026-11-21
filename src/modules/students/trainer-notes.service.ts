import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  CLOCK,
  ID_GENERATOR,
  type Clock,
  type IdGenerator,
} from '../../platform/clock-and-ids/index.js';
import { UnitOfWork } from '../../platform/database/index.js';
import type { AuthenticatedUser } from '../../shared-kernel/auth/index.js';
import { NotFoundError } from '../../shared-kernel/errors/index.js';
import {
  buildPage,
  decodeCursor,
  type PageEnvelope,
  type PageQuery,
} from '../../shared-kernel/http/index.js';
import { LinkingQueries } from '../linking/index.js';
import { TrainerNotesRepository } from './trainer-notes.repository.js';

export interface TrainerNoteResponse {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

const cursorSchema = z.object({ createdAt: z.iso.datetime(), id: z.uuid() });

const toResponse = (note: {
  id: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}): TrainerNoteResponse => ({
  id: note.id,
  content: note.content,
  createdAt: note.createdAt.toISOString(),
  updatedAt: note.updatedAt.toISOString(),
});

/**
 * Anotações privadas do treinador sobre o aluno. Só o treinador autor, com vínculo ativo, lê e
 * escreve; o aluno nunca vê (as rotas são de treinador e nada aqui chega às rotas do aluno).
 */
@Injectable()
export class TrainerNotesService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly notes: TrainerNotesRepository,
    private readonly linking: LinkingQueries,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async list(
    trainer: AuthenticatedUser,
    studentId: string,
    query: PageQuery,
  ): Promise<PageEnvelope<TrainerNoteResponse>> {
    await this.linking.assertTrainerOwnsStudent(trainer.id, studentId);
    const after = query.cursor ? decodeCursor(query.cursor, cursorSchema) : undefined;
    const rows = await this.uow.run((tx) =>
      this.notes.list(
        tx,
        { trainerId: trainer.id, studentId },
        {
          after: after && { createdAt: new Date(after.createdAt), id: after.id },
          limit: query.limit,
        },
      ),
    );
    return buildPage(rows, query.limit, toResponse, (row) => ({
      createdAt: row.createdAt.toISOString(),
      id: row.id,
    }));
  }

  async create(
    trainer: AuthenticatedUser,
    studentId: string,
    content: string,
  ): Promise<TrainerNoteResponse> {
    await this.linking.assertTrainerOwnsStudent(trainer.id, studentId);
    const note = await this.uow.run((tx) =>
      this.notes.create(tx, {
        id: this.ids.next(),
        trainerId: trainer.id,
        studentId,
        content,
        createdAt: this.clock.now(),
      }),
    );
    return toResponse(note);
  }

  async update(
    trainer: AuthenticatedUser,
    studentId: string,
    noteId: string,
    content: string,
  ): Promise<TrainerNoteResponse> {
    await this.linking.assertTrainerOwnsStudent(trainer.id, studentId);
    const note = await this.uow.run((tx) =>
      this.notes.update(
        tx,
        { id: noteId, trainerId: trainer.id, studentId },
        content,
        this.clock.now(),
      ),
    );
    if (!note) throw new NotFoundError();
    return toResponse(note);
  }

  async remove(trainer: AuthenticatedUser, studentId: string, noteId: string): Promise<void> {
    await this.linking.assertTrainerOwnsStudent(trainer.id, studentId);
    const removed = await this.uow.run((tx) =>
      this.notes.delete(tx, { id: noteId, trainerId: trainer.id, studentId }),
    );
    if (!removed) throw new NotFoundError();
  }
}
