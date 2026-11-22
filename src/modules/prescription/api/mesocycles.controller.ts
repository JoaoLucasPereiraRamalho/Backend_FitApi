import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, type AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiNoContent,
  ApiZodBody,
  ApiZodParam,
  ApiZodQuery,
  ZodValidationPipe,
} from '../../../shared-kernel/http/index.js';
import { ActivateMesocycleUseCase } from '../application/activate-mesocycle.use-case.js';
import { ArchiveMesocycleUseCase } from '../application/archive-mesocycle.use-case.js';
import {
  CloneMesocycleUseCase,
  type CloneResult,
} from '../application/clone-mesocycle.use-case.js';
import { CreateMesocycleUseCase } from '../application/create-mesocycle.use-case.js';
import { DeleteMesocycleUseCase } from '../application/delete-mesocycle.use-case.js';
import { GetMesocycleQuery } from '../application/get-mesocycle.query.js';
import { ListMesocyclesQuery } from '../application/list-mesocycles.query.js';
import {
  ListVersionsQuery,
  type MesocycleVersionView,
} from '../application/list-versions.query.js';
import type { MesocycleSummaryView, MesocycleView } from '../application/mesocycle-view.js';
import { UpdateMesocycleUseCase } from '../application/update-mesocycle.use-case.js';
import {
  cloneMesocycleSchema,
  createMesocycleSchema,
  listMesocyclesQuerySchema,
  mesocycleIdSchema,
  updateMesocycleSchema,
  type CloneMesocycleBody,
  type ListMesocyclesQuery as ListQuery,
  type MesocycleBody,
  type UpdateMesocycleBody,
} from './schemas/mesocycle.schema.js';
import {
  cloneResponse,
  mesocycleResponse,
  mesocycleSummaryResponse,
  versionResponse,
} from './schemas/responses.schema.js';

const mesocycleId = new ZodValidationPipe(mesocycleIdSchema);

@ApiTags('prescription')
@Controller('mesocycles')
export class MesocyclesController {
  constructor(
    private readonly createMesocycle: CreateMesocycleUseCase,
    private readonly updateMesocycle: UpdateMesocycleUseCase,
    private readonly deleteMesocycle: DeleteMesocycleUseCase,
    private readonly getMesocycle: GetMesocycleQuery,
    private readonly listMesocycles: ListMesocyclesQuery,
    private readonly activateMesocycle: ActivateMesocycleUseCase,
    private readonly archiveMesocycle: ArchiveMesocycleUseCase,
    private readonly cloneMesocycle: CloneMesocycleUseCase,
    private readonly listVersions: ListVersionsQuery,
  ) {}

  /** GET /v1/mesocycles?studentId=&status= */
  @ApiOperation({ summary: 'Fichas do aluno (todas as versões), mais novas primeiro' })
  @ApiZodQuery(listMesocyclesQuerySchema)
  @ApiData(200, 'Resumo das fichas', z.array(mesocycleSummaryResponse))
  @ApiErrors('NOT_FOUND')
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listMesocyclesQuerySchema)) query: ListQuery,
  ): Promise<MesocycleSummaryView[]> {
    return this.listMesocycles.execute(user, query);
  }

  /** POST /v1/mesocycles */
  @ApiOperation({ summary: 'Cria uma ficha em rascunho (pode estar incompleta)' })
  @ApiZodBody(createMesocycleSchema)
  @ApiData(201, 'Rascunho criado', mesocycleResponse)
  @ApiErrors('NOT_FOUND')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createMesocycleSchema)) body: MesocycleBody,
  ): Promise<MesocycleView> {
    return this.createMesocycle.execute(user, body);
  }

  /** GET /v1/mesocycles/:mesocycleId */
  @ApiOperation({ summary: 'Ficha completa (somente leitura se não for rascunho)' })
  @ApiZodParam('mesocycleId', mesocycleIdSchema)
  @ApiData(200, 'Ficha com sessões, itens e resumo dos exercícios', mesocycleResponse)
  @ApiErrors('NOT_FOUND')
  @Get(':mesocycleId')
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('mesocycleId', mesocycleId) id: string,
  ): Promise<MesocycleView> {
    return this.getMesocycle.execute(user, id);
  }

  /** PUT /v1/mesocycles/:mesocycleId */
  @ApiOperation({ summary: 'Substitui o conteúdo do rascunho (salvamento automático)' })
  @ApiZodParam('mesocycleId', mesocycleIdSchema)
  @ApiZodBody(updateMesocycleSchema)
  @ApiData(200, 'Rascunho salvo, com a nova versão', mesocycleResponse)
  @ApiErrors('NOT_FOUND', 'MESOCYCLE_NOT_EDITABLE', 'VERSION_CONFLICT')
  @Put(':mesocycleId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('mesocycleId', mesocycleId) id: string,
    @Body(new ZodValidationPipe(updateMesocycleSchema)) body: UpdateMesocycleBody,
  ): Promise<MesocycleView> {
    return this.updateMesocycle.execute(user, id, body);
  }

  /** DELETE /v1/mesocycles/:mesocycleId */
  @ApiOperation({ summary: 'Exclui um rascunho' })
  @ApiZodParam('mesocycleId', mesocycleIdSchema)
  @ApiNoContent('Rascunho excluído')
  @ApiErrors('NOT_FOUND', 'MESOCYCLE_INVALID_TRANSITION')
  @Delete(':mesocycleId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('mesocycleId', mesocycleId) id: string,
  ): Promise<void> {
    await this.deleteMesocycle.execute(user, id);
  }

  /** POST /v1/mesocycles/:mesocycleId/activate */
  @ApiOperation({
    summary: 'Ativa a ficha para o aluno (arquiva a ativa anterior; notifica o aluno)',
  })
  @ApiZodParam('mesocycleId', mesocycleIdSchema)
  @ApiData(200, 'Ficha ativa (ativar de novo devolve a mesma)', mesocycleResponse)
  @ApiErrors('NOT_FOUND', 'MESOCYCLE_INVALID_TRANSITION')
  @Post(':mesocycleId/activate')
  @HttpCode(HttpStatus.OK)
  activate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('mesocycleId', mesocycleId) id: string,
  ): Promise<MesocycleView> {
    return this.activateMesocycle.execute(user, id);
  }

  /** POST /v1/mesocycles/:mesocycleId/archive */
  @ApiOperation({ summary: 'Arquiva a ficha ativa (o aluno fica sem treino ativo)' })
  @ApiZodParam('mesocycleId', mesocycleIdSchema)
  @ApiData(200, 'Ficha arquivada (arquivar de novo devolve a mesma)', mesocycleResponse)
  @ApiErrors('NOT_FOUND', 'MESOCYCLE_INVALID_TRANSITION')
  @Post(':mesocycleId/archive')
  @HttpCode(HttpStatus.OK)
  archive(
    @CurrentUser() user: AuthenticatedUser,
    @Param('mesocycleId', mesocycleId) id: string,
  ): Promise<MesocycleView> {
    return this.archiveMesocycle.execute(user, id);
  }

  /** POST /v1/mesocycles/:mesocycleId/clone */
  @ApiOperation({
    summary: 'Cria rascunho a partir de qualquer ficha (mesmo aluno = nova versão, ou outro aluno)',
  })
  @ApiZodParam('mesocycleId', mesocycleIdSchema)
  @ApiZodBody(cloneMesocycleSchema)
  @ApiData(201, 'Rascunho criado; removedItems lista exercícios que não puderam ir', cloneResponse)
  @ApiErrors('NOT_FOUND')
  @Post(':mesocycleId/clone')
  @HttpCode(HttpStatus.CREATED)
  clone(
    @CurrentUser() user: AuthenticatedUser,
    @Param('mesocycleId', mesocycleId) id: string,
    @Body(new ZodValidationPipe(cloneMesocycleSchema)) body: CloneMesocycleBody,
  ): Promise<CloneResult> {
    return this.cloneMesocycle.execute(user, id, body);
  }

  /** GET /v1/mesocycles/:mesocycleId/versions */
  @ApiOperation({ summary: 'Versões da ficha para o mesmo aluno, da primeira à mais nova' })
  @ApiZodParam('mesocycleId', mesocycleIdSchema)
  @ApiData(200, 'Histórico de versões', z.array(versionResponse))
  @ApiErrors('NOT_FOUND')
  @Get(':mesocycleId/versions')
  versions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('mesocycleId', mesocycleId) id: string,
  ): Promise<MesocycleVersionView[]> {
    return this.listVersions.execute(user, id);
  }
}
