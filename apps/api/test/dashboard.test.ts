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

async function createAndPublish(cookie: string, capacity = 3): Promise<string> {
  const res = (await app.inject({
    method: 'POST',
    url: '/organizer/events',
    headers: { cookie },
    payload: {
      name: 'Evento Painel',
      startsAt: futureISO(),
      location: 'L',
      capacity,
      priceCents: 10000,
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
  priceCents = 10000,
  checkedIn = false,
): Promise<void> {
  await pool.query(
    `INSERT INTO tickets (id, event_id, buyer_email, card_number, code, status, price_cents, checked_in)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [`tkt_${code.toLowerCase()}`, eventId, 'b@example.com', '4000000000000001', code, status, priceCents, checkedIn],
  );
}

async function getDashboard(cookie: string, eventId: string): Promise<InjectResponse> {
  return app.inject({
    method: 'GET',
    url: `/organizer/events/${eventId}/dashboard`,
    headers: { cookie },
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

describe('F8 — painel (R12)', () => {
  it('agrega as seis métricas conforme o estado dos ingressos', async () => {
    const e = await createAndPublish(orgA, 3);

    await insertTicket(e, 'DASH0001', 'confirmed', 10000, false);
    await insertTicket(e, 'DASH0002', 'confirmed', 10000, true); // já passou pelo check-in
    await insertTicket(e, 'DASH0003', 'confirmed', 15000, false); // preço vigente diferente
    await insertTicket(e, 'DASH0004', 'pending', 10000, false);
    await insertTicket(e, 'DASH0005', 'refunded', 10000, false);
    await insertTicket(e, 'DASH0006', 'declined', 10000, false); // ignorado

    const res = await getDashboard(orgA, e);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      dashboard: {
        confirmed: 3,
        pending: 1,
        checkedIn: 1,
        availableSeats: 0, // 3 - (3 + 1) = -1 → 0
        revenueCents: 35000,
        refunded: 1,
      },
    });
  });

  it('receita usa o preço vigente no momento de cada compra (R03/R12)', async () => {
    const e = await createAndPublish(orgA, 5);

    // compra 1 a R$ 100,00 e compra 2 a R$ 150,00 (snapshot no ingresso).
    await insertTicket(e, 'DASH0010', 'confirmed', 10000, false);
    await insertTicket(e, 'DASH0011', 'confirmed', 15000, false);

    const res = await getDashboard(orgA, e);
    expect(res.json().dashboard.revenueCents).toBe(25000);
    expect(res.json().dashboard.availableSeats).toBe(3); // 5 - 2 confirmados
  });

  it('vagas disponíveis = lotação − (confirmados + pendentes), e zero em cancelado (R05)', async () => {
    const e = await createAndPublish(orgA, 2);
    await insertTicket(e, 'DASH0020', 'confirmed', 10000, false);
    await insertTicket(e, 'DASH0021', 'pending', 10000, false);

    const before = await getDashboard(orgA, e);
    expect(before.json().dashboard.availableSeats).toBe(0); // 2 - (1+1)

    await app.inject({
      method: 'POST',
      url: `/organizer/events/${e}/cancel`,
      headers: { cookie: orgA },
    });

    const after = await getDashboard(orgA, e);
    expect(after.json().dashboard.availableSeats).toBe(0); // cancelado → 0
  });

  it('escopo de organizador: outro organizador 403, participante 403, visitante 401', async () => {
    const e = await createAndPublish(orgA, 2);

    const other = await getDashboard(orgB, e);
    expect(other.statusCode).toBe(403);

    const part = await getDashboard(participant, e);
    expect(part.statusCode).toBe(403);

    const anon = await app.inject({
      method: 'GET',
      url: `/organizer/events/${e}/dashboard`,
    });
    expect(anon.statusCode).toBe(401);
  });
});
