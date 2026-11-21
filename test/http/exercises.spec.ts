import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import {
  exercise,
  type InMemoryLibrary,
} from '../../src/modules/library/__tests__/in-memory-library.js';
import { startIdentityApi } from './identity-app.js';

describe('biblioteca (HTTP)', () => {
  let app: NestFastifyApplication;
  let library: InMemoryLibrary;
  let token: string;
  const http = () => request(app.getHttpServer());
  const bearer = () => ({ Authorization: `Bearer ${token}` });

  beforeEach(async () => {
    ({ app, library } = await startIdentityApi());
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Treinador',
        email: 't@exemplo.com',
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    token = (
      await http().post('/v1/auth/login').send({ email: 't@exemplo.com', password: 'Senha1234' })
    ).body.data.accessToken as string;
  });

  afterEach(async () => {
    await app?.close();
  });

  it('lista com filtros na query e página por cursor', async () => {
    library.exercises = [
      exercise('Supino reto', { badgeKey: 'BENCH_PRESS' }),
      exercise('Agachamento livre', { muscleGroupKey: 'LEGS' }),
    ];

    const res = await http()
      .get('/v1/exercises?search=sup&muscleGroup=chest&limit=10')
      .set(bearer())
      .expect(200);

    expect(res.body.data).toEqual([
      expect.objectContaining({
        name: 'Supino reto',
        scope: 'BASE',
        badgeKey: 'BENCH_PRESS',
        muscleGroup: { key: 'CHEST', label: 'Peito' },
      }),
    ]);
    expect(res.body.page).toEqual({ limit: 10, nextCursor: null, hasMore: false });
  });

  it('detalhe com alternativas; id desconhecido é 404 e filtro inválido é 422', async () => {
    const bench = exercise('Supino reto');
    const dumbbell = exercise('Supino com halteres');
    library.exercises = [bench, dumbbell];
    library.addAlternative(bench.id, dumbbell.id);

    const detail = await http().get(`/v1/exercises/${bench.id}`).set(bearer()).expect(200);
    expect(detail.body.data.alternatives).toEqual([
      expect.objectContaining({ id: dumbbell.id, name: 'Supino com halteres' }),
    ]);
    await http()
      .get('/v1/exercises/00000000-0000-7000-8000-000000000999')
      .set(bearer())
      .expect(404);
    await http().get('/v1/exercises?scope=OUTRO').set(bearer()).expect(422);
  });

  it('catálogos de grupamento e equipamento, na ordem de exibição', async () => {
    const groups = await http().get('/v1/catalog/muscle-groups').set(bearer()).expect(200);
    expect(groups.body.data[0]).toEqual({ key: 'CHEST', label: 'Peito' });
    const equipment = await http().get('/v1/catalog/equipment').set(bearer()).expect(200);
    const keys = (equipment.body.data as { key: string }[]).map((item) => item.key);
    expect(keys).toContain('BARBELL');
  });

  it('cria personalizado; badgeKey no corpo é recusado (422) e nome repetido é 409', async () => {
    const body = { name: 'Remada no TRX', muscleGroupKey: 'BACK', equipmentKey: 'MACHINE' };

    const created = await http().post('/v1/exercises').set(bearer()).send(body).expect(201);
    expect(created.body.data).toMatchObject({
      name: 'Remada no TRX',
      scope: 'CUSTOM',
      badgeKey: null,
    });

    const withBadge = await http()
      .post('/v1/exercises')
      .set(bearer())
      .send({ ...body, name: 'Outro', badgeKey: 'BENCH_PRESS' })
      .expect(422);
    expect(withBadge.body.error.code).toBe('VALIDATION_ERROR');
    await http().post('/v1/exercises').set(bearer()).send(body).expect(409);
  });

  it('vídeo externo só do YouTube ou do Vimeo', async () => {
    const body = { name: 'Remada', muscleGroupKey: 'BACK', equipmentKey: 'MACHINE' };
    await http()
      .post('/v1/exercises')
      .set(bearer())
      .send({ ...body, videoUrl: 'https://exemplo.com/video.mp4' })
      .expect(422);
    await http()
      .post('/v1/exercises')
      .set(bearer())
      .send({ ...body, videoUrl: 'https://www.youtube.com/watch?v=abc' })
      .expect(201);
  });

  it('edita e arquiva o próprio; base responde 403', async () => {
    const base = exercise('Supino reto');
    library.exercises = [base];
    const created = await http()
      .post('/v1/exercises')
      .set(bearer())
      .send({ name: 'Meu supino', muscleGroupKey: 'CHEST', equipmentKey: 'BARBELL' })
      .expect(201);
    const id = created.body.data.id as string;

    await http()
      .patch(`/v1/exercises/${id}`)
      .set(bearer())
      .send({ name: 'Supino do João' })
      .expect(200);
    await http()
      .patch(`/v1/exercises/${base.id}`)
      .set(bearer())
      .send({ name: 'Outro nome' })
      .expect(403);
    await http().delete(`/v1/exercises/${id}`).set(bearer()).expect(204);
    await http().get(`/v1/exercises/${id}`).set(bearer()).expect(404);
  });

  it('define e lê as alternativas; repetir id na lista é 422', async () => {
    const bench = exercise('Supino reto');
    const dumbbell = exercise('Supino com halteres');
    library.exercises = [bench, dumbbell];

    const put = await http()
      .put(`/v1/exercises/${bench.id}/alternatives`)
      .set(bearer())
      .send({ exerciseIds: [dumbbell.id] })
      .expect(200);
    expect(put.body.data).toEqual([expect.objectContaining({ id: dumbbell.id })]);
    const get = await http()
      .get(`/v1/exercises/${bench.id}/alternatives`)
      .set(bearer())
      .expect(200);
    expect(get.body.data).toHaveLength(1);
    await http()
      .put(`/v1/exercises/${bench.id}/alternatives`)
      .set(bearer())
      .send({ exerciseIds: [dumbbell.id, dumbbell.id] })
      .expect(422);
  });
});
