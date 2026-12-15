import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { pool } from '../src/db';
import { COOKIE_NAME, hashPassword } from '../src/lib/auth';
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

function futureISO(offsetDays = 30): string {
  return new Date(Date.now() + offsetDays * 24 * 3600 * 1000).toISOString();
}

async function createEvent(cookie: string, name = 'Evento'): Promise<string> {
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
  return res.json().event.id as string;
}

async function publish(cookie: string, eventId: string): Promise<void> {
  await app.inject({
    method: 'POST',
    url: `/organizer/events/${eventId}/publish`,
    headers: { cookie },
  });
}

async function createAndPublish(cookie: string, name = 'Evento'): Promise<string> {
  const id = await createEvent(cookie, name);
  await publish(cookie, id);
  return id;
}

async function cancel(cookie: string, eventId: string): Promise<InjectResponse> {
  return app.inject({
    method: 'POST',
    url: `/organizer/events/${eventId}/cancel`,
    headers: { cookie },
  }) as Promise<InjectResponse>;
}

async function insertTicket(
  eventId: string,
  code: string,
  status: string,
): Promise<string> {
  const id = `tkt_${code.toLowerCase()}`;
  await pool.query(
    `INSERT INTO tickets (id, event_id, buyer_email, card_number, code, status, price_cents)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, eventId, 'b@example.com', '4000000000000001', code, status, 1000],
  );
  return id;
}

async function ticketStatus(id: string): Promise<string> {
  const row = await pool.query<{ status: string }>(
    'SELECT status FROM tickets WHERE id = $1',
    [id],
  );
  return row.rows[0].status;
}

let orgA = '';
let orgB = '';
let participant = '';

beforeAll(async () => {
  // Conecta o seam de F4 à transição real (pending → confirmed/declined),
  // já com a revalidação de evento de F7 (resposta tardia ignorada — R11).
  registerTicketDecisionApplier();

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

describe('F7 — cancelamento (atômico e irreversível, R11)', () => {
  it('cancelar publicado transiciona confirmed→refunded, pending→cancelled e mantém declined (R11)', async () => {
    const e = await createAndPublish(orgA, 'Cancelável');
    const conf = await insertTicket(e, 'CNC00001', 'confirmed');
    const pend = await insertTicket(e, 'CNC00002', 'pending');
    const decl = await insertTicket(e, 'CNC00003', 'declined');

    const res = await cancel(orgA, e);
    expect(res.statusCode).toBe(200);
    const { event } = res.json();
    expect(event.status).toBe('cancelled');
    expect(event.cancelledAt).toBeTruthy();

    expect(await ticketStatus(conf)).toBe('refunded');
    expect(await ticketStatus(pend)).toBe('cancelled');
    expect(await ticketStatus(decl)).toBe('declined');
  });

  it('só published é cancelável: rascunho e já cancelado → 409 invalid_transition', async () => {
    const draft = await createEvent(orgA, 'Rascunho');
    const onDraft = await cancel(orgA, draft);
    expect(onDraft.statusCode).toBe(409);
    expect(onDraft.json()).toEqual({ error: 'invalid_transition' });

    await publish(orgA, draft);
    const ok = await cancel(orgA, draft);
    expect(ok.statusCode).toBe(200);

    const again = await cancel(orgA, draft);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ error: 'invalid_transition' });
  });

  it('irreversível: editar → event_cancelled; publicar e recancelar → invalid_transition (R11)', async () => {
    const e = await createAndPublish(orgA, 'Irreversível');
    await cancel(orgA, e);

    const patch = await app.inject({
      method: 'PATCH',
      url: `/organizer/events/${e}`,
      headers: { cookie: orgA },
      payload: { name: 'outro' },
    });
    expect(patch.statusCode).toBe(409);
    expect(patch.json()).toEqual({ error: 'event_cancelled' });

    const pub = await app.inject({
      method: 'POST',
      url: `/organizer/events/${e}/publish`,
      headers: { cookie: orgA },
    });
    expect(pub.statusCode).toBe(409);
    expect(pub.json()).toEqual({ error: 'invalid_transition' });

    const recancel = await cancel(orgA, e);
    expect(recancel.statusCode).toBe(409);
    expect(recancel.json()).toEqual({ error: 'invalid_transition' });
  });

  it('resposta tardia do gateway não muda nenhum status após o cancelamento (R11)', async () => {
    const e = await createAndPublish(orgA, 'Tardio');
    const pend = await insertTicket(e, 'CNC00010', 'pending');
    const conf = await insertTicket(e, 'CNC00011', 'confirmed');

    await cancel(orgA, e);
    expect(await ticketStatus(pend)).toBe('cancelled');
    expect(await ticketStatus(conf)).toBe('refunded');

    // Respostas tardias (aprovadas) chegam depois do cancelamento.
    await app.inject({
      method: 'POST',
      url: '/internal/gateway/callback',
      payload: { ticketId: pend, approved: true },
    });
    await app.inject({
      method: 'POST',
      url: '/internal/gateway/callback',
      payload: { ticketId: conf, approved: true },
    });

    expect(await ticketStatus(pend)).toBe('cancelled');
    expect(await ticketStatus(conf)).toBe('refunded');
  });

  it('revalida o evento no seam: ingresso pendente de evento cancelado não é confirmado (R11)', async () => {
    const e = await createAndPublish(orgA, 'Revalidação');
    await cancel(orgA, e);

    // Um ingresso que, por qualquer razão, ainda esteja pending sobre um evento
    // cancelado: a revalidação de F7 impede que a resposta tardia o confirme.
    const pend = await insertTicket(e, 'CNC00020', 'pending');
    await app.inject({
      method: 'POST',
      url: '/internal/gateway/callback',
      payload: { ticketId: pend, approved: true },
    });

    expect(await ticketStatus(pend)).toBe('pending');
  });

  it('painel de evento cancelado tem vagas zero e reflete o estorno (R05)', async () => {
    const e = await createAndPublish(orgA, 'Painel');
    await insertTicket(e, 'CNC00030', 'confirmed');
    await cancel(orgA, e);

    const dash = await app.inject({
      method: 'GET',
      url: `/organizer/events/${e}/dashboard`,
      headers: { cookie: orgA },
    });
    expect(dash.statusCode).toBe(200);
    expect(dash.json().dashboard).toMatchObject({
      confirmed: 0,
      pending: 0,
      refunded: 1,
      availableSeats: 0,
    });
  });

  it('escopo de organizador (R13): outro organizador 403, participante 403, visitante 401', async () => {
    const e = await createAndPublish(orgA, 'Escopo');

    const other = await cancel(orgB, e);
    expect(other.statusCode).toBe(403);

    const part = await cancel(participant, e);
    expect(part.statusCode).toBe(403);

    const anon = await app.inject({
      method: 'POST',
      url: `/organizer/events/${e}/cancel`,
    });
    expect(anon.statusCode).toBe(401);
  });
});
