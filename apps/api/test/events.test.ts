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

let orgA = '';
let orgB = '';
let participant = '';

function futureISO(offsetDays = 30): string {
  return new Date(Date.now() + offsetDays * 24 * 3600 * 1000).toISOString();
}

function pastISO(): string {
  return new Date(Date.now() - 24 * 3600 * 1000).toISOString();
}

function createEvent(
  cookie: string,
  overrides: Record<string, unknown> = {},
): Promise<InjectResponse> {
  return app.inject({
    method: 'POST',
    url: '/organizer/events',
    headers: { cookie },
    payload: {
      name: 'Jazz no Porão',
      startsAt: futureISO(),
      location: 'Porão do Bar',
      capacity: 100,
      priceCents: 10000,
      ...overrides,
    },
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

  orgA = await login('org-a@catraca.test', 'senha-org-a');
  orgB = await login('org-b@catraca.test', 'senha-org-b');
  participant = await login('participante@catraca.test', 'senha-participante');
});

afterAll(async () => {
  await pool.end();
});

describe('F2 — eventos', () => {
  describe('criação (R01, R02, R13)', () => {
    it('organizador cria evento que nasce rascunho (201)', async () => {
      const res = await createEvent(orgA);
      expect(res.statusCode).toBe(201);
      const { event } = res.json();
      expect(event.id).toMatch(/^evt_[0-9a-z]{6}$/);
      expect(event).toMatchObject({
        organizerId: 'usr_org_a',
        name: 'Jazz no Porão',
        location: 'Porão do Bar',
        capacity: 100,
        priceCents: 10000,
        status: 'draft',
      });
      expect(event.publishedAt).toBeNull();
      expect(event.cancelledAt).toBeNull();
    });

    it('rejeita data de início no passado (400)', async () => {
      const res = await createEvent(orgA, { startsAt: pastISO() });
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid_request' });
    });

    it('rejeita corpo inválido: lotação 0, preço 0, nome vazio (400)', async () => {
      const noName = await createEvent(orgA, { name: '   ' });
      expect(noName.statusCode).toBe(400);

      const capZero = await createEvent(orgA, { capacity: 0 });
      expect(capZero.statusCode).toBe(400);

      const priceZero = await createEvent(orgA, { priceCents: 0 });
      expect(priceZero.statusCode).toBe(400);

      const capFloat = await createEvent(orgA, { capacity: 2.5 });
      expect(capFloat.statusCode).toBe(400);
    });

    it('visitante recebe 401 e participante recebe 403', async () => {
      const anon = await app.inject({
        method: 'POST',
        url: '/organizer/events',
        payload: {
          name: 'X',
          startsAt: futureISO(),
          location: 'L',
          capacity: 10,
          priceCents: 1000,
        },
      });
      expect(anon.statusCode).toBe(401);

      const part = await app.inject({
        method: 'POST',
        url: '/organizer/events',
        headers: { cookie: participant },
        payload: {
          name: 'X',
          startsAt: futureISO(),
          location: 'L',
          capacity: 10,
          priceCents: 1000,
        },
      });
      expect(part.statusCode).toBe(403);
    });
  });

  describe('lista dos próprios eventos (R13)', () => {
    it('organizador só vê os próprios eventos', async () => {
      const a = await createEvent(orgA, { name: 'Evento A1' });
      const b = await createEvent(orgB, { name: 'Evento B1' });
      const idA = a.json().event.id as string;
      const idB = b.json().event.id as string;

      const listA = await app.inject({
        method: 'GET',
        url: '/organizer/events',
        headers: { cookie: orgA },
      });
      expect(listA.statusCode).toBe(200);
      const ids = listA.json().events.map((e: any) => e.id);
      expect(ids).toContain(idA);
      expect(ids).not.toContain(idB);
    });
  });

  describe('detalhe e escopo por evento (R04, R13)', () => {
    it('dono acessa o próprio evento (200); outro organizador 403; inexistente 404', async () => {
      const a = await createEvent(orgA, { name: 'Escopo A' });
      const idA = a.json().event.id as string;

      const own = await app.inject({
        method: 'GET',
        url: `/organizer/events/${idA}`,
        headers: { cookie: orgA },
      });
      expect(own.statusCode).toBe(200);
      expect(own.json().event).toMatchObject({ id: idA, status: 'draft' });

      const other = await app.inject({
        method: 'GET',
        url: `/organizer/events/${idA}`,
        headers: { cookie: orgB },
      });
      expect(other.statusCode).toBe(403);
      expect(other.json()).toEqual({ error: 'forbidden' });

      const missing = await app.inject({
        method: 'GET',
        url: '/organizer/events/evt_zzzzzz',
        headers: { cookie: orgA },
      });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toEqual({ error: 'event_not_found' });

      const part = await app.inject({
        method: 'GET',
        url: `/organizer/events/${idA}`,
        headers: { cookie: participant },
      });
      expect(part.statusCode).toBe(403);
    });
  });

  describe('vitrine (R02)', () => {
    it('rascunho e cancelado não aparecem; publicado aparece', async () => {
      const draft = await createEvent(orgA, { name: 'Vitrine Draft' });
      const idDraft = draft.json().event.id as string;

      // publica um segundo evento
      const pub = await createEvent(orgA, { name: 'Vitrine Publicado' });
      const idPub = pub.json().event.id as string;
      const publishRes = await app.inject({
        method: 'POST',
        url: `/organizer/events/${idPub}/publish`,
        headers: { cookie: orgA },
      });
      expect(publishRes.statusCode).toBe(200);

      // cancela um terceiro (publicado e depois cancelado)
      const canc = await createEvent(orgA, { name: 'Vitrine Cancelado' });
      const idCanc = canc.json().event.id as string;
      await app.inject({
        method: 'POST',
        url: `/organizer/events/${idCanc}/publish`,
        headers: { cookie: orgA },
      });
      const cancelRes = await app.inject({
        method: 'POST',
        url: `/organizer/events/${idCanc}/cancel`,
        headers: { cookie: orgA },
      });
      expect(cancelRes.statusCode).toBe(200);

      const store = await app.inject({ method: 'GET', url: '/events' });
      expect(store.statusCode).toBe(200);
      const ids = store.json().events.map((e: any) => e.id);
      expect(ids).toContain(idPub);
      expect(ids).not.toContain(idDraft);
      expect(ids).not.toContain(idCanc);
    });
  });

  describe('ciclo de vida: publicar/cancelar (R02)', () => {
    it('publica rascunho (200) e rejeita publicar de novo (409)', async () => {
      const ev = await createEvent(orgA);
      const id = ev.json().event.id as string;

      const first = await app.inject({
        method: 'POST',
        url: `/organizer/events/${id}/publish`,
        headers: { cookie: orgA },
      });
      expect(first.statusCode).toBe(200);
      expect(first.json().event.status).toBe('published');
      expect(first.json().event.publishedAt).not.toBeNull();

      const again = await app.inject({
        method: 'POST',
        url: `/organizer/events/${id}/publish`,
        headers: { cookie: orgA },
      });
      expect(again.statusCode).toBe(409);
      expect(again.json()).toEqual({ error: 'invalid_transition' });
    });

    it('cancela publicado (200); não cancela rascunho (409); não republica cancelado (409)', async () => {
      const ev = await createEvent(orgA);
      const id = ev.json().event.id as string;

      const cancelDraft = await app.inject({
        method: 'POST',
        url: `/organizer/events/${id}/cancel`,
        headers: { cookie: orgA },
      });
      expect(cancelDraft.statusCode).toBe(409);

      await app.inject({
        method: 'POST',
        url: `/organizer/events/${id}/publish`,
        headers: { cookie: orgA },
      });
      const cancelPub = await app.inject({
        method: 'POST',
        url: `/organizer/events/${id}/cancel`,
        headers: { cookie: orgA },
      });
      expect(cancelPub.statusCode).toBe(200);
      expect(cancelPub.json().event.status).toBe('cancelled');
      expect(cancelPub.json().event.cancelledAt).not.toBeNull();

      const republish = await app.inject({
        method: 'POST',
        url: `/organizer/events/${id}/publish`,
        headers: { cookie: orgA },
      });
      expect(republish.statusCode).toBe(409);
    });
  });

  describe('edição (R01, R03)', () => {
    it('edita campos de rascunho (200) e rejeita data no passado (400)', async () => {
      const ev = await createEvent(orgA);
      const id = ev.json().event.id as string;

      const ok = await app.inject({
        method: 'PATCH',
        url: `/organizer/events/${id}`,
        headers: { cookie: orgA },
        payload: { name: 'Renomeado', location: 'Novo Local', priceCents: 15000 },
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().event).toMatchObject({
        name: 'Renomeado',
        location: 'Novo Local',
        priceCents: 15000,
      });

      const badDate = await app.inject({
        method: 'PATCH',
        url: `/organizer/events/${id}`,
        headers: { cookie: orgA },
        payload: { startsAt: pastISO() },
      });
      expect(badDate.statusCode).toBe(400);
    });

    it('rejeita reduzir a lotação abaixo das vagas ocupadas (409) e aceita aumento (R03)', async () => {
      const ev = await createEvent(orgA, { capacity: 5 });
      const id = ev.json().event.id as string;
      await app.inject({
        method: 'POST',
        url: `/organizer/events/${id}/publish`,
        headers: { cookie: orgA },
      });

      // 2 ingressos confirmados = 2 vagas ocupadas (R05)
      for (let i = 0; i < 2; i += 1) {
        await pool.query(
          `INSERT INTO tickets (id, event_id, buyer_email, card_number, code, status, price_cents)
           VALUES ($1, $2, $3, $4, $5, 'confirmed', 10000)`,
          [`tkt_occ_${i}`, id, `buyer${i}@example.com`, '4000000000000001', `OCCUP${i}X`],
        );
      }

      const reduce = await app.inject({
        method: 'PATCH',
        url: `/organizer/events/${id}`,
        headers: { cookie: orgA },
        payload: { capacity: 1 },
      });
      expect(reduce.statusCode).toBe(409);
      expect(reduce.json()).toEqual({ error: 'capacity_conflict' });

      const equal = await app.inject({
        method: 'PATCH',
        url: `/organizer/events/${id}`,
        headers: { cookie: orgA },
        payload: { capacity: 2 },
      });
      expect(equal.statusCode).toBe(200);

      const increase = await app.inject({
        method: 'PATCH',
        url: `/organizer/events/${id}`,
        headers: { cookie: orgA },
        payload: { capacity: 3 },
      });
      expect(increase.statusCode).toBe(200);
      expect(increase.json().event.capacity).toBe(3);
    });

    it('rejeita editar evento cancelado (409)', async () => {
      const ev = await createEvent(orgA);
      const id = ev.json().event.id as string;
      await app.inject({
        method: 'POST',
        url: `/organizer/events/${id}/publish`,
        headers: { cookie: orgA },
      });
      await app.inject({
        method: 'POST',
        url: `/organizer/events/${id}/cancel`,
        headers: { cookie: orgA },
      });

      const edit = await app.inject({
        method: 'PATCH',
        url: `/organizer/events/${id}`,
        headers: { cookie: orgA },
        payload: { name: 'Não pode' },
      });
      expect(edit.statusCode).toBe(409);
      expect(edit.json()).toEqual({ error: 'event_cancelled' });
    });
  });
});
