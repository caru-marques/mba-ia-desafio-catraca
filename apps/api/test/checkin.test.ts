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

async function login(email: string, password: string): Promise<string> {
  const res = (await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email, password },
  })) as InjectResponse;
  return sessionCookie(res);
}

function futureISO(offsetDays = 30): string {
  return new Date(Date.now() + offsetDays * 24 * 3600 * 1000).toISOString();
}

async function createAndPublish(cookie: string, name = 'Evento'): Promise<string> {
  const res = (await app.inject({
    method: 'POST',
    url: '/organizer/events',
    headers: { cookie },
    payload: {
      name,
      startsAt: futureISO(),
      location: 'L',
      capacity: 10,
      priceCents: 1000,
    },
  })) as InjectResponse;
  const id = res.json().event.id as string;
  await app.inject({
    method: 'POST',
    url: `/organizer/events/${id}/publish`,
    headers: { cookie },
  });
  return id;
}

async function insertTicket(
  eventId: string,
  code: string,
  status: string,
  checkedIn = false,
): Promise<string> {
  const id = `tkt_${code.toLowerCase()}`;
  await pool.query(
    `INSERT INTO tickets (id, event_id, buyer_email, card_number, code, status, price_cents, checked_in)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, eventId, 'b@example.com', '4000000000000001', code, status, 1000, checkedIn],
  );
  return id;
}

async function doCheckIn(
  cookie: string,
  eventId: string,
  code: string,
): Promise<InjectResponse> {
  return app.inject({
    method: 'POST',
    url: `/organizer/events/${eventId}/check-in`,
    headers: { cookie },
    payload: { code },
  }) as Promise<InjectResponse>;
}

let orgA = '';
let orgB = '';
let participant = '';

beforeAll(async () => {
  await pool.query('TRUNCATE users, events, tickets RESTART IDENTITY CASCADE');

  const fixtures: Array<[string, string, string, string, string]> = [
    ['usr_org_a', 'org-a@catraca.test', 'senha-org-a', 'Organizador A', 'organizer'],
    ['usr_org_b', 'org-b@catraca.test', 'senha-org-b', 'Organizador B', 'organizer'],
    ['usr_participante', 'participante@catraca.test', 'senha-participante', 'Participante', 'participant'],
  ];
  for (const [id, email, password, name, role] of fixtures) {
    await pool.query(
      'INSERT INTO users (id, email, password_hash, name, role) VALUES ($1,$2,$3,$4,$5)',
      [id, email, await hashPassword(password), name, role],
    );
  }

  orgA = await login('org-a@catraca.test', 'senha-org-a');
  orgB = await login('org-b@catraca.test', 'senha-org-b');
  participant = await login('participante@catraca.test', 'senha-participante');
});

afterAll(async () => {
  await pool.end();
});

describe('F6 — check-in (ordem exata de R10)', () => {
  it('responde as 5 mensagens de R10 na ordem correta', async () => {
    const e1 = await createAndPublish(orgA, 'Evento A');
    const e2 = await createAndPublish(orgA, 'Evento B');

    // C1 confirmado (não usado), C2 pending, C3 confirmado de outro evento.
    const c1 = await insertTicket(e1, 'CHK00001', 'confirmed');
    const c2 = await insertTicket(e1, 'CHK00002', 'pending');
    const c3 = await insertTicket(e2, 'CHK00003', 'confirmed');

    // código inexistente → inválido
    const invalid = await doCheckIn(orgA, e1, 'ZZZZZZZZ');
    expect(invalid.statusCode).toBe(200);
    expect(invalid.json()).toEqual({ message: 'Ingresso inválido para este evento' });

    // código de outro evento → inválido
    const otherEvent = await doCheckIn(orgA, e1, 'CHK00003');
    expect(otherEvent.json()).toEqual({ message: 'Ingresso inválido para este evento' });
    void c3;

    // confirmado e não usado → liberada (e marca checked_in)
    const release = await doCheckIn(orgA, e1, 'CHK00001');
    expect(release.json()).toEqual({ message: 'Entrada liberada' });
    void c1;

    // de novo → já utilizado
    const again = await doCheckIn(orgA, e1, 'CHK00001');
    expect(again.json()).toEqual({ message: 'Ingresso já utilizado' });

    // pending → não confirmado
    const notConfirmed = await doCheckIn(orgA, e1, 'CHK00002');
    expect(notConfirmed.json()).toEqual({ message: 'Ingresso não confirmado' });
    void c2;
  });

  it('em evento cancelado: código válido → "Evento cancelado"; inválido → "Ingresso inválido"', async () => {
    const e = await createAndPublish(orgA, 'Cancelável');
    await insertTicket(e, 'CHK0000A', 'confirmed');

    await app.inject({
      method: 'POST',
      url: `/organizer/events/${e}/cancel`,
      headers: { cookie: orgA },
    });

    const cancelled = await doCheckIn(orgA, e, 'CHK0000A');
    expect(cancelled.statusCode).toBe(200);
    expect(cancelled.json()).toEqual({ message: 'Evento cancelado' });

    // o passo 1 de R10 vem antes do 2: código inválido em evento cancelado.
    const invalid = await doCheckIn(orgA, e, 'ZZZZZZZZ');
    expect(invalid.json()).toEqual({ message: 'Ingresso inválido para este evento' });
  });

  it('check-in não muda o status; só marca checked_in', async () => {
    const e = await createAndPublish(orgA, 'Flag');
    const id = await insertTicket(e, 'CHK0000B', 'confirmed');

    const before = await pool.query<{ status: string; checked_in: boolean }>(
      'SELECT status, checked_in FROM tickets WHERE id = $1',
      [id],
    );
    expect(before.rows[0]).toEqual({ status: 'confirmed', checked_in: false });

    const res = await doCheckIn(orgA, e, 'CHK0000B');
    expect(res.json()).toEqual({ message: 'Entrada liberada' });

    const after = await pool.query<{ status: string; checked_in: boolean }>(
      'SELECT status, checked_in FROM tickets WHERE id = $1',
      [id],
    );
    expect(after.rows[0]).toEqual({ status: 'confirmed', checked_in: true });
  });

  it('escopo de organizador: outro organizador 403, participante 403, visitante 401', async () => {
    const e = await createAndPublish(orgA, 'Escopo');
    await insertTicket(e, 'CHK0000C', 'confirmed');

    const other = await doCheckIn(orgB, e, 'CHK0000C');
    expect(other.statusCode).toBe(403);

    const part = await doCheckIn(participant, e, 'CHK0000C');
    expect(part.statusCode).toBe(403);

    const anon = await app.inject({
      method: 'POST',
      url: `/organizer/events/${e}/check-in`,
      payload: { code: 'CHK0000C' },
    });
    expect(anon.statusCode).toBe(401);
  });

  it('corpo sem code responde 400', async () => {
    const e = await createAndPublish(orgA, 'SemCódigo');
    const res = await app.inject({
      method: 'POST',
      url: `/organizer/events/${e}/check-in`,
      headers: { cookie: orgA },
      payload: {},
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'invalid_request' });
  });
});
