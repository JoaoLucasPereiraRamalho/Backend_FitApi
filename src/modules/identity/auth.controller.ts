import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ZodValidationPipe } from '../../shared-kernel/http/index.js';
import { IdentityService } from './identity.service.js';
import {
  toTrainerRegistrationResponse,
  type TrainerRegistrationResponse,
} from './identity.mapper.js';
import {
  registerTrainerSchema,
  type RegisterTrainerInput,
} from './schemas/register-trainer.schema.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly identity: IdentityService) {}

  /** POST /v1/auth/register/trainer — público. Tokens de sessão chegam no FT-10. */
  @Post('register/trainer')
  @HttpCode(HttpStatus.CREATED)
  async registerTrainer(
    @Body(new ZodValidationPipe(registerTrainerSchema)) body: RegisterTrainerInput,
  ): Promise<TrainerRegistrationResponse> {
    const { acceptedTerms: _accepted, ...command } = body;
    return toTrainerRegistrationResponse(await this.identity.registerTrainer(command));
  }
}
