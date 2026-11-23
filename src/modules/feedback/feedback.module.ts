import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/index.js';
import { FeedbackController } from './feedback.controller.js';
import { FeedbackPersonalData } from './feedback-personal-data.js';
import { FeedbackRepository } from './feedback.repository.js';
import { FeedbackService } from './feedback.service.js';

@Module({
  imports: [IdentityModule],
  controllers: [FeedbackController],
  providers: [FeedbackRepository, FeedbackService, FeedbackPersonalData],
  exports: [FeedbackPersonalData],
})
export class FeedbackModule {}
