import { FixedClock } from '../../../platform/clock-and-ids/index.js';
import { provisionalStudentStatus } from '../student-status.js';

const clock = new FixedClock(new Date('2026-11-21T12:00:00Z'));
const daysAgo = (days: number) => new Date(clock.now().getTime() - days * 86_400_000);
const status = (input: {
  linkActive?: boolean;
  linkedDaysAgo?: number;
  accessDaysAgo?: number | null;
}) =>
  provisionalStudentStatus({
    linkActive: input.linkActive ?? true,
    linkedSince: daysAgo(input.linkedDaysAgo ?? 100),
    lastAccessAt:
      input.accessDaysAgo === null || input.accessDaysAgo === undefined
        ? null
        : daysAgo(input.accessDaysAgo),
    now: clock.now(),
    inactiveAfterDays: 7,
  });

describe('status provisório do aluno', () => {
  it('vínculo ativo e acesso recente: ACTIVE', () => {
    expect(status({ accessDaysAgo: 0 })).toBe('ACTIVE');
    expect(status({ accessDaysAgo: 7 })).toBe('ACTIVE');
  });

  it('sem acesso há mais de 7 dias: INACTIVE', () => {
    expect(status({ accessDaysAgo: 7.01 })).toBe('INACTIVE');
    expect(status({ accessDaysAgo: null })).toBe('INACTIVE');
  });

  it('recém-vinculado que ainda não entrou conta a partir do vínculo', () => {
    expect(status({ linkedDaysAgo: 2, accessDaysAgo: null })).toBe('ACTIVE');
    expect(status({ linkedDaysAgo: 8, accessDaysAgo: null })).toBe('INACTIVE');
  });

  it('vínculo encerrado é sempre INACTIVE', () => {
    expect(status({ linkActive: false, accessDaysAgo: 0 })).toBe('INACTIVE');
  });
});
