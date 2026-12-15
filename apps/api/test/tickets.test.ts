import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { buildApp } from '../src/app';
import { pool } from '../src/db';
import { COOKIE_NAME, hashPassword } from '../src/lib/auth';
import { countOccupiedSeats } from '../src/lib/events';
import { registerTicketDecisionApplier } from '../src/lib/tickets';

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

let orgA = '';
let participant = '';
let participant2 = '';

function futureISO(offsetDays = 30): string {
  return new Date(Date.now() + offsetDays * 24 * 3600 * 1000).toISOString();
}

async function createAndPublish(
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
      capacity: 10,
      priceCents: 10000,
      ...overrides,
    },
  })) as InjectResponse;
  const id = res.json().event.id as string;
  const pub = await app.inject({
    method: 'POST',
    url: `/organizer/events/${id}/publish`,
    headers: { cookie },
  });
  expect(pub.statusCode).toBe(200);
  return id;
}

async function buy(cookie: string, eventId: string, cardNumber: string) {
  return app.inject({
    method: 'POST',
    url: '/purchases',
    headers: { cookie },
    payload: { eventId, cardNumber },
  }) as Promise<InjectResponse>;
}

beforeAll(async () => {
  // F3 conecta o seam de F4 à transição real de status (pending → confirmed/declined).
  registerTicketDecisionApplier();

  await pool.query('TRUNCATE users, events, tickets RESTART IDENTITY CASCADE');

  const fixtures: Array<[string, string, string, string, string]> = [
    ['usr_org_a', 'org-a@catraca.test', 'senha-org-a', 'Organizador A', 'organizer'],
    ['usr_participante', 'participante@catraca.test', 'senha-participante', 'Participante Seed', 'participant'],
    ['usr_participante2', 'participante2@catraca.test', 'senha-participante2', 'Participante Dois', 'participant'],
  ];
  for (const [id, email, password, name, role] of fixtures) {
    await pool.query(
      'INSERT INTO users (id, email, password_hash, name, role) VALUES ($1,$2,$3,$4,$5)',
      [id, email, await hashPassword(password), name, role],
    );
  }

  orgA = await login('org-a@catraca.test', 'senha-org-a');
  participant = await login('participante@catraca.test', 'senha-participante');
  participant2 = await login('participante2@catraca.test', 'senha-participante2');
});

afterAll(async () => {
  await pool.end();
});

beforeEach(() => {
  // A rota dispara `initiateCharge` no gateway; nos gates o gateway é real, mas
  // aqui o mock garante determinismo sem depender da rede.
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        accepted: true,
        ticketId: 'x',
        approved: true,
        delayMs: 0,
      }),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('F3 — ingressos e compras', () => {
  it('compra nasce pendente, ocupa vaga e devolve 202 (R06)', async () => {
    const eventId = await createAndPublish(orgA, { capacity: 2, priceCents: 10000 });

    const res = await buy(participant, eventId, '4000000000000001');
    expect(res.statusCode).toBe(202);

    const { ticket } = res.json();
    expect(ticket.id).toMatch(/^tkt_[0-9a-z]{6}$/);
    expect(ticket.code).toHaveLength(8);
    expect(ticket).toMatchObject({
      eventId,
      status: 'pending',
      priceCents: 10000,
      checkedIn: false,
    });
    expect(ticket.event).toMatchObject({ id: eventId, name: 'Jazz no Porão' });

    const store = await app.inject({ method: 'GET', url: '/events' });
    const ev = store.json().events.find((e: any) => e.id === eventId);
    expect(ev.availableSeats).toBe(1);
  });

  it('cartão fora de 16 dígitos é rejeitado antes de criar o ingresso (R08/brief)', async () => {
    const eventId = await createAndPublish(orgA, { capacity: 5 });

    const res = await buy(participant, eventId, '123');
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: 'invalid_request' });

    const { rows } = await pool.query<{ count: string }>(
      'SELECT COUNT(*)::int AS count FROM tickets WHERE event_id = $1',
      [eventId],
    );
    expect(Number(rows[0].count)).toBe(0);
  });

  it('rascunho e cancelado não aceitam compra → 404 (R02)', async () => {
    const draft = (await app.inject({
      method: 'POST',
      url: '/organizer/events',
      headers: { cookie: orgA },
      payload: {
        name: 'Rascunho',
        startsAt: futureISO(),
        location: 'L',
        capacity: 5,
        priceCents: 1000,
      },
    })) as InjectResponse;
    const draftId = draft.json().event.id as string;

    const onDraft = await buy(participant, draftId, '4000000000000001');
    expect(onDraft.statusCode).toBe(404);
    expect(onDraft.json()).toEqual({ error: 'event_not_available' });

    await app.inject({
      method: 'POST',
      url: `/organizer/events/${draftId}/publish`,
      headers: { cookie: orgA },
    });
    await app.inject({
      method: 'POST',
      url: `/organizer/events/${draftId}/cancel`,
      headers: { cookie: orgA },
    });

    const onCancelled = await buy(participant, draftId, '4000000000000001');
    expect(onCancelled.statusCode).toBe(404);
    expect(onCancelled.json()).toEqual({ error: 'event_not_available' });
  });

  it('decisão aprovada → confirmed; recusada → declined e libera a vaga (R08)', async () => {
    const eventId = await createAndPublish(orgA, { capacity: 2 });

    const first = await buy(participant, eventId, '4000000000000001');
    const firstId = first.json().ticket.id as string;

    await app.inject({
      method: 'POST',
      url: '/internal/gateway/callback',
      payload: { ticketId: firstId, approved: true },
    });
    let row = await pool.query<{ status: string }>(
      'SELECT status FROM tickets WHERE id = $1',
      [firstId],
    );
    expect(row.rows[0].status).toBe('confirmed');

    const second = await buy(participant, eventId, '4000000000000004');
    const secondId = second.json().ticket.id as string;
    expect(second.statusCode).toBe(202);

    const storeFull = await app.inject({ method: 'GET', url: '/events' });
    expect(storeFull.json().events.find((e: any) => e.id === eventId).availableSeats).toBe(0);

    await app.inject({
      method: 'POST',
      url: '/internal/gateway/callback',
      payload: { ticketId: secondId, approved: false },
    });
    row = await pool.query<{ status: string }>(
      'SELECT status FROM tickets WHERE id = $1',
      [secondId],
    );
    expect(row.rows[0].status).toBe('declined');

    const storeAfter = await app.inject({ method: 'GET', url: '/events' });
    expect(storeAfter.json().events.find((e: any) => e.id === eventId).availableSeats).toBe(1);
  });

  it('callback não altera ingresso fora de pending (guarda R11)', async () => {
    const eventId = await createAndPublish(orgA, { capacity: 5 });
    await pool.query(
      `INSERT INTO tickets (id, event_id, buyer_email, card_number, code, status, price_cents)
       VALUES ('tkt_guard', $1, 'b@x.com', '4000000000000001', 'GUARD001', 'declined', 1000)`,
      [eventId],
    );

    await app.inject({
      method: 'POST',
      url: '/internal/gateway/callback',
      payload: { ticketId: 'tkt_guard', approved: true },
    });

    const row = await pool.query<{ status: string }>(
      'SELECT status FROM tickets WHERE id = $1',
      ['tkt_guard'],
    );
    expect(row.rows[0].status).toBe('declined');
  });

  it('códigos únicos e "Meus ingressos" isolado por participante (R09)', async () => {
    const eventId = await createAndPublish(orgA, { capacity: 10 });

    const b1 = await buy(participant, eventId, '4000000000000001');
    const b2 = await buy(participant, eventId, '4000000000000001');
    const code1 = b1.json().ticket.code as string;
    const code2 = b2.json().ticket.code as string;
    expect(code1).not.toBe(code2);
    expect(code1).toHaveLength(8);

    const mine = await app.inject({
      method: 'GET',
      url: '/me/tickets',
      headers: { cookie: participant },
    });
    expect(mine.statusCode).toBe(200);
    const codes = mine.json().tickets.map((t: any) => t.code);
    expect(codes).toContain(code1);
    expect(codes).toContain(code2);
    expect(mine.json().tickets[0].event).toBeTruthy();

    const other = await app.inject({
      method: 'GET',
      url: '/me/tickets',
      headers: { cookie: participant2 },
    });
    expect(other.statusCode).toBe(200);
    expect(other.json().tickets.length).toBe(0);

    const anon = await app.inject({ method: 'GET', url: '/me/tickets' });
    expect(anon.statusCode).toBe(401);
  });

  it('rajada: 30 compras simultâneas → 5×202 e 25×409, ocupadas == lotação (R07)', async () => {
    const eventId = await createAndPublish(orgA, { capacity: 5 });

    const results = await Promise.all(
      Array.from({ length: 30 }, () => buy(participant, eventId, '4000000000000001')),
    );

    const statuses = results.map((r) => r.statusCode);
    expect(statuses.filter((s) => s === 202).length).toBe(5);
    expect(statuses.filter((s) => s === 409).length).toBe(25);

    for (const r of results) {
      if (r.statusCode === 409) {
        expect(r.json()).toEqual({ error: 'sold_out' });
      }
    }

    expect(await countOccupiedSeats(eventId)).toBe(5);
  });
});
