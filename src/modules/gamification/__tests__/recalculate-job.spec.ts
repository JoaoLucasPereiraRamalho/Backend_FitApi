import type { RecalculateStudentGamificationUseCase } from '../application/recalculate-student-gamification.use-case.js';
import { GamificationRecalculateJob } from '../gamification-recalculate.job.js';
import { STUDENT } from './in-memory-gamification.js';

describe('job gamification-recalculate', () => {
  const setup = () => {
    const recalculation = { execute: vi.fn().mockResolvedValue({}) };
    const job = new GamificationRecalculateJob(
      recalculation as unknown as RecalculateStudentGamificationUseCase,
    );
    return { job, recalculation };
  };

  it('recalcula o aluno do pedido, com retentativa e dead letter na fila', async () => {
    const { job, recalculation } = setup();

    await job.run({ studentId: STUDENT });

    expect(recalculation.execute).toHaveBeenCalledWith(STUDENT);
    expect(job).toMatchObject({
      name: 'gamification-recalculate',
      retryLimit: 5,
      retryDelaySeconds: 30,
    });
  });

  it('pedido malformado falha (vai para a retentativa e depois para a dead letter)', async () => {
    const { job, recalculation } = setup();

    await expect(job.run({ studentId: 'x' })).rejects.toThrow();
    expect(recalculation.execute).not.toHaveBeenCalled();
  });

  it('falha do recálculo sobe para o pg-boss tentar de novo', async () => {
    const { job, recalculation } = setup();
    recalculation.execute.mockRejectedValueOnce(new Error('banco fora'));

    await expect(job.run({ studentId: STUDENT })).rejects.toThrow('banco fora');
  });
});
