import { z } from 'zod';

export const sendFeedbackSchema = z.object({
  category: z.enum(['BUG', 'SUGGESTION', 'QUESTION', 'OTHER']),
  message: z.string().trim().min(5, 'Conte um pouco mais (5 caracteres ou mais).').max(2000),
  /** Tela onde a pessoa estava (rota do app ou do painel), para a triagem. */
  screen: z.string().trim().max(120).optional(),
});
export type SendFeedbackInput = z.infer<typeof sendFeedbackSchema>;

export const feedbackResponse = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
});
