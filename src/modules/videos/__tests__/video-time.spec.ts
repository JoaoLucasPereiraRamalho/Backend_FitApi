import { FixedClock, UuidV7Generator } from '../../../platform/clock-and-ids/index.js';
import { createdAtWindow, monthRange } from '../video-time.js';

describe('tempo do vídeo', () => {
  it('a janela de created_at sai do próprio UUID v7 (um dia para cada lado)', () => {
    const at = new Date('2026-12-31T23:30:00Z');
    const id = new UuidV7Generator(new FixedClock(at)).next();

    expect(createdAtWindow(id)).toEqual({
      gte: new Date('2026-12-30T23:30:00Z'),
      lt: new Date('2027-01-01T23:30:00Z'),
    });
  });

  it('id que não é v7 (ou é anterior a 2020) não limita a busca', () => {
    expect(createdAtWindow('00000000-0000-7000-8000-000000000001')).toBeNull();
    expect(createdAtWindow('6f1c4f8e-1d2a-4b3c-8d4e-5f6a7b8c9d0e')).toBeNull();
  });

  it('mês AAAA-MM vira o intervalo das partições, em UTC', () => {
    expect(monthRange('2026-12')).toEqual({
      gte: new Date('2026-12-01T00:00:00Z'),
      lt: new Date('2027-01-01T00:00:00Z'),
    });
  });
});
