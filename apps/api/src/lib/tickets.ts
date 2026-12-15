import { pool } from '../db';
import {
  countOccupiedSeats,
  EventRow,
  findEventById,
  listPublishedEvents,
  PublicEvent,
  toPublicEvent,
} from './events';
import { isValidCardNumber, newTicketCode, newTicketId } from './ids';
import { initiateCharge, InvalidCardNumberError, setGatewayDecisionApplier } from './payments';

export type TicketStatus =
  | 'pending'
  | 'confirmed'
  | 'declined'
  | 'cancelled'
  | 'refunded';

/** Linha de `tickets` no banco (F3 é a fonte do modelo). */
export interface TicketRow {
  id: string;
  event_id: string;
  participant_id: string | null;
  buyer_email: string;
  card_number: string;
  code: string;
  status: TicketStatus;
  price_cents: number;
  checked_in: boolean;
  created_at: Date;
  updated_at: Date;
}

/** Evento embutido no ingresso serializado (R09). */
export interface TicketEvent {
  id: string;
  name: string;
  startsAt: string;
  location: string;
}

/** Ingresso serializado para a API (JSON camelCase). */
export interface PublicTicket {
  id: string;
  eventId: string;
  code: string;
  status: TicketStatus;
  priceCents: number;
  checkedIn: boolean;
  createdAt: string;
  event: TicketEvent;
}

/** Evento não publicado/não cancelado não aceita compra (R02). */
export class EventNotAvailableError extends Error {
  constructor() {
    super('event is not available for purchase');
    this.name = 'EventNotAvailableError';
  }
}

/** Sem vaga: ocupadas (pending + confirmed) == lotação (R07). */
export class SoldOutError extends Error {
  constructor() {
    super('event is sold out');
    this.name = 'SoldOutError';
  }
}

/** Entrada da capacidade de compra, compartilhada pela vitrine (F3) e pela API de parceiros (F5). */
export interface PurchaseInput {
  eventId: string;
  buyerEmail: string;
  cardNumber: string;
  participantId?: string | null;
}

const TICKET_COLUMNS =
  'id, event_id, participant_id, buyer_email, card_number, code, status, price_cents, checked_in, created_at, updated_at';

const TICKET_JOIN_COLUMNS = `t.id, t.event_id, t.participant_id, t.buyer_email, t.card_number,
  t.code, t.status, t.price_cents, t.checked_in, t.created_at, t.updated_at,
  e.name AS event_name, e.starts_at AS event_starts_at, e.location AS event_location`;

/** Linha de ingresso com os campos do evento embutidos (para serialização R09). */
export interface TicketRowWithEvent extends TicketRow {
  event_name: string;
  event_starts_at: Date;
  event_location: string;
}

function ticketEventFromRow(row: TicketRowWithEvent): TicketEvent {
  return {
    id: row.event_id,
    name: row.event_name,
    startsAt: row.event_starts_at.toISOString(),
    location: row.event_location,
  };
}

export function toPublicTicket(row: TicketRowWithEvent): PublicTicket {
  return {
    id: row.id,
    eventId: row.event_id,
    code: row.code,
    status: row.status,
    priceCents: row.price_cents,
    checkedIn: row.checked_in,
    createdAt: row.created_at.toISOString(),
    event: ticketEventFromRow(row),
  };
}

/** Busca o ingresso por id (linha crua, sem evento). */
export async function findTicketById(id: string): Promise<TicketRow | null> {
  const { rows } = await pool.query<TicketRow>(
    `SELECT ${TICKET_COLUMNS} FROM tickets WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** Busca o ingresso por id já com o evento embutido (para respostas da API). */
export async function findPublicTicketById(id: string): Promise<PublicTicket | null> {
  const { rows } = await pool.query<TicketRowWithEvent>(
    `SELECT ${TICKET_JOIN_COLUMNS}
       FROM tickets t
       JOIN events e ON e.id = t.event_id
      WHERE t.id = $1`,
    [id],
  );
  return rows[0] ? toPublicTicket(rows[0]) : null;
}

/** "Meus ingressos" do participante (R09), mais recentes primeiro. */
export async function listTicketsByParticipant(
  participantId: string,
): Promise<PublicTicket[]> {
  const { rows } = await pool.query<TicketRowWithEvent>(
    `SELECT ${TICKET_JOIN_COLUMNS}
       FROM tickets t
       JOIN events e ON e.id = t.event_id
      WHERE t.participant_id = $1
      ORDER BY t.created_at DESC`,
    [participantId],
  );
  return rows.map(toPublicTicket);
}

/**
 * Compra de um ingresso (R05–R07).
 *
 * Serializa compras simultâneas do mesmo evento com `SELECT ... FOR UPDATE` na
 * linha do evento e reconta as vagas ocupadas (pending + confirmed) dentro da
 * mesma transação — as vagas ocupadas nunca passam da lotação, mesmo sob
 * concorrência (R07).
 */
export async function purchaseTicket(input: PurchaseInput): Promise<TicketRow> {
  // Valida o cartão ANTES de qualquer I/O de banco: inválido nunca cria ingresso
  // nem chama o gateway (brief do gateway / R08).
  if (!isValidCardNumber(input.cardNumber)) {
    throw new InvalidCardNumberError();
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const eventRes = await client.query<EventRow>(
      `SELECT id, status, capacity, price_cents FROM events WHERE id = $1 FOR UPDATE`,
      [input.eventId],
    );
    const event = eventRes.rows[0];
    if (!event || event.status !== 'published') {
      await client.query('ROLLBACK');
      throw new EventNotAvailableError();
    }

    const occupiedRes = await client.query<{ count: string }>(
      `SELECT COUNT(*)::int AS count
         FROM tickets
        WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
      [input.eventId],
    );
    const occupied = Number(occupiedRes.rows[0]?.count ?? 0);
    if (occupied >= event.capacity) {
      await client.query('ROLLBACK');
      throw new SoldOutError();
    }

    const id = newTicketId();
    const code = newTicketCode();
    const inserted = await client.query<TicketRow>(
      `INSERT INTO tickets (id, event_id, participant_id, buyer_email, card_number, code, status, price_cents)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7)
       RETURNING ${TICKET_COLUMNS}`,
      [
        id,
        input.eventId,
        input.participantId ?? null,
        input.buyerEmail,
        input.cardNumber,
        code,
        event.price_cents,
      ],
    );

    await client.query('COMMIT');
    return inserted.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Aplica a decisão do gateway no ingresso (R08): aprovado → `confirmed`;
 * recusado → `declined` (e a vaga é liberada, pois a contagem só considera
 * `pending` + `confirmed`). Duas camadas de defesa para R11:
 *
 * 1. Revalida o evento (adicionado por F7): se o evento está `cancelled`, a
 *    resposta tardia do gateway é ignorada por completo — nenhum status muda.
 * 2. Guarda atômica `WHERE status = 'pending'`: após o cancelamento nenhum
 *    ingresso está `pending`, então o callback tardio não casa com linha alguma.
 */
export async function applyGatewayDecision(
  ticketId: string,
  approved: boolean,
): Promise<void> {
  const ticket = await findTicketById(ticketId);
  if (!ticket) return;

  const event = await findEventById(ticket.event_id);
  if (!event || event.status === 'cancelled') return; // resposta tardia ignorada (R11)

  const status: TicketStatus = approved ? 'confirmed' : 'declined';
  await pool.query(
    `UPDATE tickets SET status = $1, updated_at = now()
      WHERE id = $2 AND status = 'pending'`,
    [status, ticketId],
  );
}

/** Conecta o seam de F4 ao aplicador real de F3 (transição `pending → confirmed/declined`). */
export function registerTicketDecisionApplier(): void {
  setGatewayDecisionApplier(async (decision) => {
    await applyGatewayDecision(decision.ticketId, decision.approved);
  });
}

/** Vitrine com vagas: evento publicado + `availableSeats = capacity − ocupadas` (R05/R07). */
export async function listPublishedEventsWithAvailability(): Promise<
  Array<PublicEvent & { availableSeats: number }>
> {
  const events = await listPublishedEvents();
  return Promise.all(
    events.map(async (event) => ({
      ...toPublicEvent(event),
      availableSeats: Math.max(0, event.capacity - (await countOccupiedSeats(event.id))),
    })),
  );
}

/**
 * Dispara a cobrança no gateway após a compra (fora da transação). A decisão
 * assíncrona chega depois via callback (R06/R08).
 */
export async function chargeTicket(ticketId: string, cardNumber: string): Promise<void> {
  await initiateCharge(ticketId, cardNumber);
}
