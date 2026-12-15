import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { pool } from '../src/db';
import { COOKIE_NAME, hashPassword } from '../src/lib/auth';
import { config } from '../src/config';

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

const KEY_HEADERS = { 'x-api-key': config.partnerApiKey };

function futureISO(offsetDays = 30): string {
  return new Date(Date.now() + offsetDays * 24 * 3600 * 1000).toISOString();
}

async function createEvent(
  cookie: string,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const res = (await app.inject({
    method: 'POST',
    url: '/organizer/events',
    headers: { cookie },
    payload: {
      name: 'Jazz no Porão',
      startsAt: futureISO(),
      location: 'Porão do Bar',
      capacity: 2,
      priceCents: 10000,
      ...overrides,
    },
  })) as InjectResponse;
  return res.json().event.id as string;
}

async function publish(cookie: string, eventId: string): Promise<void> {
  const res = await app.inject({
    method: 'POST',
    url: `/organizer/events/${eventId}/publish`,
    headers: { cookie },
  });
  expect(res.statusCode).toBe(200);
}

async function buyPartner(
  eventId: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = KEY_HEADERS,
): Promise<InjectResponse> {
  return app.inject({
    method: 'POST',
    url: `/api/partner/events/${eventId}/purchases`,
    headers,
    payload: body,
  }) as Promise<InjectResponse>;
}

let orgA = '';

beforeAll(async () => {
  await pool.query('TRUNCATE users, events, tickets RESTART IDENTITY CASCADE');
  await pool.query(
    `INSERT INTO users (id, email, password_hash, name, role)
     VALUES ($1,$2,$3,$4,'organizer')`,
    ['usr_org_a', 'org-a@catraca.test', await hashPassword('senha-org-a'), 'Organizador A'],
  );
  orgA = await login('org-a@catraca.test', 'senha-org-a');
});

afterAll(async () => {
  await pool.end();
});

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ accepted: true, ticketId: 'x', approved: true, delayMs: 0 }),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('F5 — API de parceiros', () => {
  it('as três rotas exigem X-Api-Key → 401 sem ou com chave inválida', async () => {
    const noKey1 = await app.inject({ method: 'GET', url: '/api/partner/events' });
    expect(noKey1.statusCode).toBe(401);
    expect(noKey1.json()).toEqual({ error: 'unauthorized' });

    const noKey2 = await buyPartner('evt_zzzzzz', { buyerEmail: 'a@b.c', cardNumber: '4000000000000001' }, {});
    expect(noKey2.statusCode).toBe(401);
    expect(noKey2.json()).toEqual({ error: 'unauthorized' });

    const noKey3 = await app.inject({ method: 'GET', url: '/api/partner/tickets/tkt_zzzzzz' });
    expect(noKey3.statusCode).toBe(401);

    const badKey = await app.inject({
      method: 'GET',
      url: '/api/partner/events',
      headers: { 'x-api-key': 'chave-errada' },
    });
    expect(badKey.statusCode).toBe(401);
    expect(badKey.json()).toEqual({ error: 'unauthorized' });
  });

  it('lista apenas eventos publicados e não cancelados, com availableSeats (R02/R05)', async () => {
    const draft = await createEvent(orgA, { name: 'Rascunho' });
    const pub = await createEvent(orgA, { name: 'Publicado', capacity: 2, priceCents: 10000 });
    await publish(orgA, pub);

    const list = await app.inject({
      method: 'GET',
      url: '/api/partner/events',
      headers: KEY_HEADERS,
    });
    expect(list.statusCode).toBe(200);
    const ids = list.json().map((e: any) => e.id);
    expect(ids).toContain(pub);
    expect(ids).not.toContain(draft);

    const pubItem = list.json().find((e: any) => e.id === pub);
    expect(pubItem).toMatchObject({
      id: pub,
      name: 'Publicado',
      priceCents: 10000,
      availableSeats: 2,
    });
    expect(pubItem.startsAt).toBeTruthy();
    expect(Object.keys(pubItem).sort()).toEqual(
      ['availableSeats', 'id', 'name', 'priceCents', 'startsAt'].sort(),
    );
  });

  it('compra responde 202 com pending e ocupa vaga (R06)', async () => {
    const pub = await createEvent(orgA, { capacity: 2 });
    await publish(orgA, pub);

    const res = await buyPartner(pub, {
      buyerEmail: 't2@example.com',
      cardNumber: '4000000000000001',
    });
    expect(res.statusCode).toBe(202);
    const body = res.json();
    expect(body).toMatchObject({ status: 'pending' });
    expect(body.ticketId).toMatch(/^tkt_[0-9a-z]{6}$/);
    expect(body.code).toHaveLength(8);

    const list = await app.inject({ method: 'GET', url: '/api/partner/events', headers: KEY_HEADERS });
    expect(list.json().find((e: any) => e.id === pub).availableSeats).toBe(1);
  });

  it('erros da compra na ordem 422 → 404 → 409', async () => {
    const pub = await createEvent(orgA, { capacity: 1 });
    await publish(orgA, pub);

    // 422: campo faltando, e-mail mal formado, cartão sem 16 dígitos
    const missing = await buyPartner(pub, { cardNumber: '4000000000000001' });
    expect(missing.statusCode).toBe(422);
    expect(missing.json()).toEqual({ error: 'invalid_request' });

    const badEmail = await buyPartner(pub, { buyerEmail: 'nao-e-email', cardNumber: '4000000000000001' });
    expect(badEmail.statusCode).toBe(422);

    const badCard = await buyPartner(pub, { buyerEmail: 'a@b.c', cardNumber: '123' });
    expect(badCard.statusCode).toBe(422);
    expect(badCard.json()).toEqual({ error: 'invalid_request' });

    // 404: evento inexistente
    const missingEvent = await buyPartner('evt_zzzzzz', { buyerEmail: 'a@b.c', cardNumber: '4000000000000001' });
    expect(missingEvent.statusCode).toBe(404);
    expect(missingEvent.json()).toEqual({ error: 'event_not_available' });

    // 404: rascunho
    const draft = await createEvent(orgA, { name: 'Rascunho' });
    const onDraft = await buyPartner(draft, { buyerEmail: 'a@b.c', cardNumber: '4000000000000001' });
    expect(onDraft.statusCode).toBe(404);
    expect(onDraft.json()).toEqual({ error: 'event_not_available' });

    // ocupa a única vaga e tenta de novo → 409 sold_out
    const first = await buyPartner(pub, { buyerEmail: 'a@b.c', cardNumber: '4000000000000001' });
    expect(first.statusCode).toBe(202);
    const soldOut = await buyPartner(pub, { buyerEmail: 'b@b.c', cardNumber: '4000000000000001' });
    expect(soldOut.statusCode).toBe(409);
    expect(soldOut.json()).toEqual({ error: 'sold_out' });
  });

  it('consulta ingresso de qualquer canal (200) e inexistente (404)', async () => {
    const pub = await createEvent(orgA, { capacity: 2 });
    await publish(orgA, pub);

    const bought = await buyPartner(pub, { buyerEmail: 't@example.com', cardNumber: '4000000000000001' });
    const ticketId = bought.json().ticketId as string;

    const found = await app.inject({
      method: 'GET',
      url: `/api/partner/tickets/${ticketId}`,
      headers: KEY_HEADERS,
    });
    expect(found.statusCode).toBe(200);
    expect(found.json()).toMatchObject({
      ticketId,
      eventId: pub,
      status: 'pending',
      checkedIn: false,
    });
    expect(found.json().code).toHaveLength(8);

    const missing = await app.inject({
      method: 'GET',
      url: '/api/partner/tickets/tkt_zzzzzz',
      headers: KEY_HEADERS,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: 'ticket_not_found' });
  });

  it('compra pela API não vincula conta (participant_id IS NULL)', async () => {
    const pub = await createEvent(orgA, { capacity: 5 });
    await publish(orgA, pub);

    const bought = await buyPartner(pub, { buyerEmail: 'api@example.com', cardNumber: '4000000000000001' });
    const ticketId = bought.json().ticketId as string;

    const row = await pool.query<{ participant_id: string | null }>(
      'SELECT participant_id FROM tickets WHERE id = $1',
      [ticketId],
    );
    expect(row.rows[0].participant_id).toBeNull();
  });
});
