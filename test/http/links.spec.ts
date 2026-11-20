import { Controller, Get, Param, UseGuards } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import type { InMemoryLinks } from '../../src/modules/linking/__tests__/in-memory-links.js';
import { LinkingModule, StudentOwnershipGuard } from '../../src/modules/linking/index.js';
import { Roles } from '../../src/shared-kernel/auth/index.js';
import { startIdentityApi } from './identity-app.js';

/** Rota de aluno só do teste, protegida pela regra de propriedade. */
@Roles('TRAINER')
@Controller('test-students')
class StudentAreaController {
  @UseGuards(StudentOwnershipGuard)
  @Get(':studentId')
  overview(@Param('studentId') studentId: string) {
    return { studentId };
  }
}

describe('vínculo e regra de propriedade (HTTP)', () => {
  let app: NestFastifyApplication;
  let links: InMemoryLinks;
  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  const login = async (email: string) =>
    (await http().post('/v1/auth/login').send({ email, password: 'Senha1234' }).expect(200)).body
      .data.accessToken as string;
  const trainer = async (email: string) => {
    await http()
      .post('/v1/auth/register/trainer')
      .send({
        name: 'Treinador',
        email,
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        cref: '123456-G/SP',
        acceptedTerms: true,
      })
      .expect(201);
    return login(email);
  };
  const linkedStudent = async (trainerToken: string, email: string) => {
    const invite = await http().post('/v1/invites').set(bearer(trainerToken)).send({}).expect(201);
    const res = await http()
      .post('/v1/auth/register/student')
      .send({
        name: 'Aluno',
        email,
        password: 'Senha1234',
        timezone: 'America/Sao_Paulo',
        acceptedTerms: true,
        inviteToken: (invite.body.data.url as string).split('/convite/')[1],
      })
      .expect(201);
    return { id: res.body.data.userId as string, token: await login(email) };
  };

  let trainerA: string;
  let trainerB: string;
  let student: { id: string; token: string };

  beforeEach(async () => {
    ({ app, links } = await startIdentityApi({
      controllers: [StudentAreaController],
      // Como um módulo consumidor faria: importa o LinkingModule para usar a guarda.
      imports: [LinkingModule],
    }));
    trainerA = await trainer('a@exemplo.com');
    trainerB = await trainer('b@exemplo.com');
    student = await linkedStudent(trainerA, 'aluno@exemplo.com');
  });

  afterEach(async () => {
    await app?.close();
  });

  it('treinador B recebe 404 ao acessar aluno do treinador A; A acessa normalmente', async () => {
    await http().get(`/v1/test-students/${student.id}`).set(bearer(trainerA)).expect(200);

    const res = await http()
      .get(`/v1/test-students/${student.id}`)
      .set(bearer(trainerB))
      .expect(404);
    await http().delete(`/v1/students/${student.id}/link`).set(bearer(trainerB)).expect(404);

    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(links.rows[0]?.status).toBe('ACTIVE');
  });

  it('aluno inexistente e id inválido também respondem 404', async () => {
    await http()
      .get('/v1/test-students/00000000-0000-7000-8000-000000000099')
      .set(bearer(trainerA))
      .expect(404);
    await http().get('/v1/test-students/abc').set(bearer(trainerA)).expect(404);
  });

  it('o aluno encerra o vínculo: histórico mantido e o treinador perde o acesso', async () => {
    await http().delete('/v1/me/link').set(bearer(student.token)).expect(204);

    expect(links.rows).toEqual([
      expect.objectContaining({ status: 'ENDED', endedBy: 'STUDENT', endedAt: expect.any(Date) }),
    ]);
    await http().get(`/v1/test-students/${student.id}`).set(bearer(trainerA)).expect(404);
    const again = await http().delete('/v1/me/link').set(bearer(student.token)).expect(409);
    expect(again.body.error.code).toBe('LINK_NOT_ACTIVE');
  });

  it('o treinador remove o aluno; depois o aluno pode aceitar convite de outro treinador', async () => {
    await http().delete(`/v1/students/${student.id}/link`).set(bearer(trainerA)).expect(204);
    expect(links.rows[0]).toMatchObject({ status: 'ENDED', endedBy: 'TRAINER' });

    const invite = await http().post('/v1/invites').set(bearer(trainerB)).send({}).expect(201);
    await http()
      .post('/v1/invites/accept')
      .set(bearer(student.token))
      .send({ inviteId: invite.body.data.id as string })
      .expect(201);

    await http().get(`/v1/test-students/${student.id}`).set(bearer(trainerB)).expect(200);
    await http().get(`/v1/test-students/${student.id}`).set(bearer(trainerA)).expect(404);
    expect(links.rows).toHaveLength(2);
  });

  it('cada rota é de um papel: aluno não remove aluno, treinador não usa /me/link', async () => {
    await http().delete(`/v1/students/${student.id}/link`).set(bearer(student.token)).expect(403);
    await http().delete('/v1/me/link').set(bearer(trainerA)).expect(403);
  });
});
