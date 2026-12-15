import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { pool } from '../src/db';
import { COOKIE_NAME, hashPassword } from '../src/lib/auth';

const app = buildApp();

interface InjectResponse {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  json(): any;
}

function sessionCookie(res: InjectResponse): string {
  const raw = res.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : [raw];
  for (const c of list) {
    if (c && c.startsWith(`${COOKIE_NAME}=`)) {
      const value = c.split(';')[0].slice(COOKIE_NAME.length + 1);
      return `${COOKIE_NAME}=${value}`;
    }
  }
  throw new Error('resposta sem cookie de sessão');
}

function login(email: string, password: string) {
  return app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email, password },
  }) as Promise<InjectResponse>;
}

function signup(name: string, email: string, password: string) {
  return app.inject({
    method: 'POST',
    url: '/auth/signup',
    payload: { name, email, password },
  }) as Promise<InjectResponse>;
}

beforeAll(async () => {
  await pool.query('TRUNCATE users, events, tickets RESTART IDENTITY CASCADE');

  const fixtures: Array<[string, string, string, string, string]> = [
    ['usr_org_a', 'org-a@catraca.test', 'senha-org-a', 'Organizador A', 'organizer'],
    ['usr_org_b', 'org-b@catraca.test', 'senha-org-b', 'Organizador B', 'organizer'],
    ['usr_participante', 'participante@catraca.test', 'senha-participante', 'Participante Seed', 'participant'],
  ];
  for (const [id, email, password, name, role] of fixtures) {
    await pool.query(
      'INSERT INTO users (id, email, password_hash, name, role) VALUES ($1,$2,$3,$4,$5)',
      [id, email, await hashPassword(password), name, role],
    );
  }

  await pool.query(
    `INSERT INTO events (id, organizer_id, name, starts_at, location, capacity, price_cents, status)
     VALUES
       ('evt_a', 'usr_org_a', 'Evento A', now() + interval '1 day', 'Local A', 10, 10000, 'published'),
       ('evt_b', 'usr_org_b', 'Evento B', now() + interval '1 day', 'Local B', 10, 10000, 'published')`,
  );
});

afterAll(async () => {
  await pool.end();
});

describe('F1 — contas e acesso', () => {
  describe('signup (participante)', () => {
    it('cria a própria conta (201) e não vaza o hash', async () => {
      const res = await signup('Ana', 'ana@example.com', 'senha123');
      expect(res.statusCode).toBe(201);
      const { user } = res.json();
      expect(user).toMatchObject({
        email: 'ana@example.com',
        name: 'Ana',
        role: 'participant',
      });
      expect(user.id).toMatch(/^usr_[0-9a-z]{10}$/);
      expect(user.password_hash).toBeUndefined();
    });

    it('rejeita e-mail duplicado (409)', async () => {
      await signup('Bia', 'bia@example.com', 'senha123');
      const res = await signup('Bia', 'bia@example.com', 'senha123');
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: 'email_in_use' });
    });

    it('trata o e-mail com case-insensível (409 no duplicado)', async () => {
      await signup('Duda', 'duda@example.com', 'senha123');
      const res = await signup('Duda', 'DUDA@example.com', 'senha123');
      expect(res.statusCode).toBe(409);
    });

    it('rejeita corpo inválido (400)', async () => {
      const res = await signup('X', 'nao-email', '123');
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_request' });
    });

    it('rejeita senha curta (400)', async () => {
      const res = await signup('Cid', 'cid@example.com', '123');
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_request' });
    });

    it('não permite cadastro de organizador (400)', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/signup',
        payload: {
          name: 'Zed',
          email: 'zed@example.com',
          password: 'senha123',
          role: 'organizer',
        },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_request' });
    });
  });

  describe('login / logout / me', () => {
    it('login válido define cookie e retorna o usuário', async () => {
      const res = await login('ana@example.com', 'senha123');
      expect(res.statusCode).toBe(200);
      expect(res.json().user).toMatchObject({
        email: 'ana@example.com',
        role: 'participant',
      });
      expect(sessionCookie(res)).toMatch(new RegExp(`^${COOKIE_NAME}=`));
    });

    it('login com senha errada retorna 401', async () => {
      const res = await login('ana@example.com', 'errada!');
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: 'invalid_credentials' });
    });

    it('conta de organizador vem da seed e faz login', async () => {
      const res = await login('org-a@catraca.test', 'senha-org-a');
      expect(res.statusCode).toBe(200);
      expect(res.json().user).toMatchObject({
        email: 'org-a@catraca.test',
        role: 'organizer',
      });
    });

    it('me retorna a sessão atual; sem cookie retorna 401', async () => {
      const cookie = sessionCookie(await login('ana@example.com', 'senha123'));

      const me = await app.inject({
        method: 'GET',
        url: '/auth/me',
        headers: { cookie },
      });
      expect(me.statusCode).toBe(200);
      expect(me.json().user).toMatchObject({
        email: 'ana@example.com',
        role: 'participant',
      });

      const anon = await app.inject({ method: 'GET', url: '/auth/me' });
      expect(anon.statusCode).toBe(401);
      expect(anon.json()).toEqual({ error: 'unauthorized' });
    });

    it('logout responde 204 e limpa o cookie de sessão', async () => {
      const cookie = sessionCookie(await login('ana@example.com', 'senha123'));
      const tokenValue = cookie.slice(COOKIE_NAME.length + 1);

      const out = await app.inject({
        method: 'POST',
        url: '/auth/logout',
        headers: { cookie },
      });
      expect(out.statusCode).toBe(204);

      const setCookies = out.headers['set-cookie'];
      const sc = Array.isArray(setCookies)
        ? setCookies.join('; ')
        : String(setCookies ?? '');
      expect(sc).toContain(`${COOKIE_NAME}=`);
      expect(sc).not.toContain(tokenValue);
    });
  });

  describe('área de organizador (R13)', () => {
    it('visitante (sem sessão) recebe 401', async () => {
      const res = await app.inject({ method: 'GET', url: '/organizer/area' });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: 'unauthorized' });
    });

    it('participante recebe 403', async () => {
      const cookie = sessionCookie(await login('ana@example.com', 'senha123'));
      const res = await app.inject({
        method: 'GET',
        url: '/organizer/area',
        headers: { cookie },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: 'forbidden' });
    });

    it('organizador recebe 200', async () => {
      const cookie = sessionCookie(await login('org-a@catraca.test', 'senha-org-a'));
      const res = await app.inject({
        method: 'GET',
        url: '/organizer/area',
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().user).toMatchObject({
        email: 'org-a@catraca.test',
        role: 'organizer',
      });
    });
  });

  describe('escopo de organizador por evento (R13)', () => {
    it('dono acessa o próprio evento (200)', async () => {
      const cookie = sessionCookie(await login('org-a@catraca.test', 'senha-org-a'));
      const res = await app.inject({
        method: 'GET',
        url: '/organizer/events/evt_a',
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().event).toMatchObject({
        id: 'evt_a',
        name: 'Evento A',
        status: 'published',
      });
    });

    it('evento de outro organizador é negado (403)', async () => {
      const cookie = sessionCookie(await login('org-a@catraca.test', 'senha-org-a'));
      const res = await app.inject({
        method: 'GET',
        url: '/organizer/events/evt_b',
        headers: { cookie },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({ error: 'forbidden' });
    });

    it('evento inexistente retorna 404', async () => {
      const cookie = sessionCookie(await login('org-a@catraca.test', 'senha-org-a'));
      const res = await app.inject({
        method: 'GET',
        url: '/organizer/events/evt_zz',
        headers: { cookie },
      });
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'event_not_found' });
    });

    it('organizador B acessa o próprio evento (200)', async () => {
      const cookie = sessionCookie(await login('org-b@catraca.test', 'senha-org-b'));
      const res = await app.inject({
        method: 'GET',
        url: '/organizer/events/evt_b',
        headers: { cookie },
      });
      expect(res.statusCode).toBe(200);
    });

    it('participante é negado na rota de evento (403)', async () => {
      const cookie = sessionCookie(
        await login('participante@catraca.test', 'senha-participante'),
      );
      const res = await app.inject({
        method: 'GET',
        url: '/organizer/events/evt_a',
        headers: { cookie },
      });
      expect(res.statusCode).toBe(403);
    });
  });
});
