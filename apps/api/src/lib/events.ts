import { pool } from '../db';
import { newEventId } from './ids';

export type EventStatus = 'draft' | 'published' | 'cancelled';

/** Linha de `events` no banco. Fonte única do tipo (usada por F1/F2). */
export interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  starts_at: Date;
  location: string;
  capacity: number;
  price_cents: number;
  status: EventStatus;
  created_at: Date;
  published_at: Date | null;
  cancelled_at: Date | null;
}

/** Evento serializado para a API (JSON camelCase). */
export interface PublicEvent {
  id: string;
  organizerId: string;
  name: string;
  startsAt: string;
  location: string;
  capacity: number;
  priceCents: number;
  status: EventStatus;
  createdAt: string;
  publishedAt: string | null;
  cancelledAt: string | null;
}

/** Campos aceitos ao criar um evento (R01). */
export interface EventInput {
  organizerId: string;
  name: string;
  startsAt: Date;
  location: string;
  capacity: number;
  priceCents: number;
}

/** Campos aceitos ao editar um evento (PATCH parcial). */
export interface EventUpdate {
  name?: string;
  startsAt?: Date;
  location?: string;
  capacity?: number;
  priceCents?: number;
}

const EVENT_COLUMNS =
  'id, organizer_id, name, starts_at, location, capacity, price_cents, status, created_at, published_at, cancelled_at';

export function toPublicEvent(row: EventRow): PublicEvent {
  return {
    id: row.id,
    organizerId: row.organizer_id,
    name: row.name,
    startsAt: row.starts_at.toISOString(),
    location: row.location,
    capacity: row.capacity,
    priceCents: row.price_cents,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    publishedAt: row.published_at ? row.published_at.toISOString() : null,
    cancelledAt: row.cancelled_at ? row.cancelled_at.toISOString() : null,
  };
}

export async function findEventById(id: string): Promise<EventRow | null> {
  const { rows } = await pool.query<EventRow>(
    `SELECT ${EVENT_COLUMNS} FROM events WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** Todos os eventos de um organizador (draft, published e cancelled) — R13. */
export async function listOrganizerEvents(
  organizerId: string,
): Promise<EventRow[]> {
  const { rows } = await pool.query<EventRow>(
    `SELECT ${EVENT_COLUMNS} FROM events WHERE organizer_id = $1 ORDER BY created_at DESC`,
    [organizerId],
  );
  return rows;
}

/** Vitrine: somente eventos publicados e não cancelados — R02. */
export async function listPublishedEvents(): Promise<EventRow[]> {
  const { rows } = await pool.query<EventRow>(
    `SELECT ${EVENT_COLUMNS} FROM events WHERE status = 'published' ORDER BY starts_at ASC`,
  );
  return rows;
}

/**
 * Vagas ocupadas = ingressos `pending` + `confirmed` (R05).
 * F2 usa este número para o guard de R03 (lotação nunca abaixo das vagas ocupadas).
 * A definição completa de vagas é de F3; aqui contamos direto na tabela `tickets`.
 */
export async function countOccupiedSeats(eventId: string): Promise<number> {
  const { rows } = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::int AS count
       FROM tickets
      WHERE event_id = $1 AND status IN ('pending', 'confirmed')`,
    [eventId],
  );
  return Number(rows[0]?.count ?? 0);
}

export async function insertEvent(input: EventInput): Promise<EventRow> {
  const id = newEventId();
  const { rows } = await pool.query<EventRow>(
    `INSERT INTO events (id, organizer_id, name, starts_at, location, capacity, price_cents, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft')
     RETURNING ${EVENT_COLUMNS}`,
    [
      id,
      input.organizerId,
      input.name,
      input.startsAt,
      input.location,
      input.capacity,
      input.priceCents,
    ],
  );
  return rows[0];
}

const UPDATE_COLUMNS: Record<keyof EventUpdate, string> = {
  name: 'name',
  startsAt: 'starts_at',
  location: 'location',
  capacity: 'capacity',
  priceCents: 'price_cents',
};

export async function updateEventRow(
  id: string,
  update: EventUpdate,
): Promise<EventRow> {
  const sets: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  for (const [key, value] of Object.entries(update)) {
    const col = UPDATE_COLUMNS[key as keyof EventUpdate];
    sets.push(`${col} = $${i}`);
    values.push(value);
    i += 1;
  }
  values.push(id);
  const { rows } = await pool.query<EventRow>(
    `UPDATE events SET ${sets.join(', ')} WHERE id = $${i} RETURNING ${EVENT_COLUMNS}`,
    values,
  );
  return rows[0];
}

/** rascunho → publicado (R02). Define `published_at`. */
export async function publishEventRow(id: string): Promise<EventRow> {
  const { rows } = await pool.query<EventRow>(
    `UPDATE events SET status = 'published', published_at = now() WHERE id = $1 RETURNING ${EVENT_COLUMNS}`,
    [id],
  );
  return rows[0];
}

/** publicado → cancelado. Define `cancelled_at`. */
export async function cancelEventRow(id: string): Promise<EventRow> {
  const { rows } = await pool.query<EventRow>(
    `UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1 RETURNING ${EVENT_COLUMNS}`,
    [id],
  );
  return rows[0];
}
