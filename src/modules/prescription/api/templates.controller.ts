import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, Roles, type AuthenticatedUser } from '../../../shared-kernel/auth/index.js';
import {
  ApiData,
  ApiErrors,
  ApiNoContent,
  ApiZodBody,
  ApiZodParam,
  ZodValidationPipe,
} from '../../../shared-kernel/http/index.js';
import type { CloneResult } from '../application/clone-mesocycle.use-case.js';
import { CreateTemplateUseCase } from '../application/create-template.use-case.js';
import { DeleteTemplateUseCase } from '../application/delete-template.use-case.js';
import { InstantiateTemplateUseCase } from '../application/instantiate-template.use-case.js';
import type { TemplateSummaryView, TemplateView } from '../application/template-view.js';
import { TemplateQueries } from '../application/template.queries.js';
import {
  cloneResponse,
  templateResponse,
  templateSummaryResponse,
} from './schemas/responses.schema.js';
import {
  createTemplateSchema,
  instantiateTemplateSchema,
  templateIdSchema,
  type CreateTemplateBody,
  type InstantiateTemplateBody,
} from './schemas/template.schema.js';

const templateId = new ZodValidationPipe(templateIdSchema);

@ApiTags('prescription')
@Roles('TRAINER')
@Controller('templates')
export class TemplatesController {
  constructor(
    private readonly createTemplate: CreateTemplateUseCase,
    private readonly deleteTemplate: DeleteTemplateUseCase,
    private readonly instantiateTemplate: InstantiateTemplateUseCase,
    private readonly queries: TemplateQueries,
  ) {}

  /** GET /v1/templates */
  @ApiOperation({ summary: 'Templates do treinador, mais novos primeiro' })
  @ApiData(200, 'Resumo dos templates', z.array(templateSummaryResponse))
  @Get()
  list(@CurrentUser() user: AuthenticatedUser): Promise<TemplateSummaryView[]> {
    return this.queries.list(user);
  }

  /** POST /v1/templates */
  @ApiOperation({ summary: 'Salva a estrutura de uma ficha como template (sem dados do aluno)' })
  @ApiZodBody(createTemplateSchema)
  @ApiData(201, 'Template criado', templateResponse)
  @ApiErrors('NOT_FOUND')
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createTemplateSchema)) body: CreateTemplateBody,
  ): Promise<TemplateView> {
    return this.createTemplate.execute(user, body);
  }

  /** GET /v1/templates/:templateId */
  @ApiOperation({ summary: 'Estrutura do template' })
  @ApiZodParam('templateId', templateIdSchema)
  @ApiData(200, 'Template com sessões e itens', templateResponse)
  @ApiErrors('NOT_FOUND')
  @Get(':templateId')
  detail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('templateId', templateId) id: string,
  ): Promise<TemplateView> {
    return this.queries.detail(user, id);
  }

  /** DELETE /v1/templates/:templateId */
  @ApiOperation({ summary: 'Exclui o template (as fichas criadas a partir dele não mudam)' })
  @ApiZodParam('templateId', templateIdSchema)
  @ApiNoContent('Template excluído')
  @ApiErrors('NOT_FOUND')
  @Delete(':templateId')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('templateId', templateId) id: string,
  ): Promise<void> {
    await this.deleteTemplate.execute(user, id);
  }

  /** POST /v1/templates/:templateId/instantiate */
  @ApiOperation({ summary: 'Cria um rascunho independente para um aluno a partir do template' })
  @ApiZodParam('templateId', templateIdSchema)
  @ApiZodBody(instantiateTemplateSchema)
  @ApiData(201, 'Rascunho criado; removedItems lista exercícios que não puderam ir', cloneResponse)
  @ApiErrors('NOT_FOUND')
  @Post(':templateId/instantiate')
  @HttpCode(HttpStatus.CREATED)
  instantiate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('templateId', templateId) id: string,
    @Body(new ZodValidationPipe(instantiateTemplateSchema)) body: InstantiateTemplateBody,
  ): Promise<CloneResult> {
    return this.instantiateTemplate.execute(user, id, body);
  }
}
