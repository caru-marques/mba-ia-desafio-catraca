import { FastifyReply, FastifyRequest } from 'fastify';
import { pool } from '../db';
import { COOKIE_NAME, TokenPayload, verifyToken } from '../lib/auth';

declare module 'fastify' {
  interface FastifyRequest {
    /** Usuário autenticado (populado por `authenticate`). */
    user?: TokenPayload;
    /** Evento carregado por `requireEventOwner`. */
    event?: EventRow;
  }
}

export interface EventRow {
  id: string;
  organizer_id: string;
  name: string;
  starts_at: Date;
  location: string;
  capacity: number;
  price_cents: number;
  status: 'draft' | 'published' | 'cancelled';
  created_at: Date;
  published_at: Date | null;
  cancelled_at: Date | null;
}

/**
 * Lê o cookie de sessão, valida o JWT e popula `request.user`.
 * 401 se não houver cookie ou se o token for inválido/expirado.
 */
export async function authenticate(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const token = request.cookies?.[COOKIE_NAME];
  if (!token) {
    return reply.code(401).send({ error: 'unauthorized' });
  }

  let payload: TokenPayload;
  try {
    payload = verifyToken(token);
  } catch {
    return reply.code(401).send({ error: 'unauthorized' });
  }

  request.user = payload;
}

/**
 * Guarda de papel: exige um usuário com role `organizer`.
 * Usar após `authenticate`. 403 para participante.
 */
export async function requireOrganizer(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (!request.user) {
    return reply.code(401).send({ error: 'unauthorized' });
  }
  if (request.user.role !== 'organizer') {
    return reply.code(403).send({ error: 'forbidden' });
  }
}

/**
 * Escopo de organizador: carrega o evento de `:eventId` e garante que
 * pertence ao organizador autenticado. 404 se não existe, 403 se é de
 * outro organizador. Em caso de sucesso, popula `request.event`.
 * Usar após `authenticate` + `requireOrganizer`.
 */
export async function requireEventOwner(
  request: FastifyRequest<{ Params: { eventId: string } }>,
  reply: FastifyReply,
): Promise<void> {
  if (!request.user) {
    return reply.code(401).send({ error: 'unauthorized' });
  }

  const event = await findEventById(request.params.eventId);
  if (!event) {
    return reply.code(404).send({ error: 'event_not_found' });
  }
  if (event.organizer_id !== request.user.sub) {
    return reply.code(403).send({ error: 'forbidden' });
  }

  request.event = event;
}

export async function findEventById(eventId: string): Promise<EventRow | null> {
  const { rows } = await pool.query<EventRow>(
    'SELECT * FROM events WHERE id = $1',
    [eventId],
  );
  return rows[0] ?? null;
}
