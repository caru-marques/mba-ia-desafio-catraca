import { FastifyInstance } from 'fastify';
import {
  authenticate,
  requireEventOwner,
  requireOrganizer,
} from '../middleware/auth';
import {
  countOccupiedSeats,
  EventUpdate,
  insertEvent,
  listOrganizerEvents,
  publishEventRow,
  toPublicEvent,
  updateEventRow,
} from '../lib/events';
import { cancelEvent, EventNotCancellableError } from '../lib/cancellation';
import { listPublishedEventsWithAvailability } from '../lib/tickets';

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Valida data ISO e exige que esteja no futuro (R01). */
function parseFutureDate(value: unknown): Date | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.getTime() > Date.now() ? d : null;
}

/** Lotaçna: inteiro, mínimo 1 (R01). */
function parseCapacity(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1
    ? value
    : null;
}

/** Preço em centavos: inteiro, maior que zero (R01). */
function parsePriceCents(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
    ? value
    : null;
}

export async function eventRoutes(app: FastifyInstance): Promise<void> {
  // Vitrine (pública): somente publicados e não cancelados — R02; inclui vagas (F3).
  app.get('/events', async () => {
    const events = await listPublishedEventsWithAvailability();
    return { events };
  });

  // Criação: nasce rascunho — R01/R02.
  app.post(
    '/organizer/events',
    { preHandler: [authenticate, requireOrganizer] },
    async (request, reply) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const name = body.name;
      const location = body.location;
      const startsAt = parseFutureDate(body.startsAt);
      const capacity = parseCapacity(body.capacity);
      const priceCents = parsePriceCents(body.priceCents);

      if (
        !isNonEmptyString(name) ||
        !isNonEmptyString(location) ||
        startsAt === null ||
        capacity === null ||
        priceCents === null
      ) {
        return reply.code(400).send({ error: 'invalid_request' });
      }

      const event = await insertEvent({
        organizerId: request.user!.sub,
        name: name.trim(),
        startsAt,
        location: location.trim(),
        capacity,
        priceCents,
      });
      return reply.code(201).send({ event: toPublicEvent(event) });
    },
  );

  // Lista os próprios eventos — R13.
  app.get(
    '/organizer/events',
    { preHandler: [authenticate, requireOrganizer] },
    async (request) => {
      const events = await listOrganizerEvents(request.user!.sub);
      return { events: events.map(toPublicEvent) };
    },
  );

  // Detalhe (página de gestão) — R04/R13.
  app.get(
    '/organizer/events/:eventId',
    { preHandler: [authenticate, requireOrganizer, requireEventOwner] },
    async (request) => {
      return { event: toPublicEvent(request.event!) };
    },
  );

  // Edição (PATCH parcial) — R01/R03.
  app.patch(
    '/organizer/events/:eventId',
    { preHandler: [authenticate, requireOrganizer, requireEventOwner] },
    async (request, reply) => {
      const event = request.event!;
      if (event.status === 'cancelled') {
        return reply.code(409).send({ error: 'event_cancelled' });
      }

      const body = (request.body ?? {}) as Record<string, unknown>;
      const update: EventUpdate = {};

      if ('name' in body) {
        if (!isNonEmptyString(body.name)) {
          return reply.code(400).send({ error: 'invalid_request' });
        }
        update.name = body.name.trim();
      }
      if ('location' in body) {
        if (!isNonEmptyString(body.location)) {
          return reply.code(400).send({ error: 'invalid_request' });
        }
        update.location = body.location.trim();
      }
      if ('startsAt' in body) {
        const d = parseFutureDate(body.startsAt);
        if (d === null) {
          return reply.code(400).send({ error: 'invalid_request' });
        }
        update.startsAt = d;
      }
      if ('capacity' in body) {
        const capacity = parseCapacity(body.capacity);
        if (capacity === null) {
          return reply.code(400).send({ error: 'invalid_request' });
        }
        const occupied = await countOccupiedSeats(event.id);
        if (capacity < occupied) {
          return reply.code(409).send({ error: 'capacity_conflict' });
        }
        update.capacity = capacity;
      }
      if ('priceCents' in body) {
        const priceCents = parsePriceCents(body.priceCents);
        if (priceCents === null) {
          return reply.code(400).send({ error: 'invalid_request' });
        }
        update.priceCents = priceCents;
      }

      if (Object.keys(update).length === 0) {
        return { event: toPublicEvent(event) };
      }

      const updated = await updateEventRow(event.id, update);
      return { event: toPublicEvent(updated) };
    },
  );

  // Publicar: somente rascunho → publicado — R02.
  app.post(
    '/organizer/events/:eventId/publish',
    { preHandler: [authenticate, requireOrganizer, requireEventOwner] },
    async (request, reply) => {
      const event = request.event!;
      if (event.status !== 'draft') {
        return reply.code(409).send({ error: 'invalid_transition' });
      }
      const published = await publishEventRow(event.id);
      return { event: toPublicEvent(published) };
    },
  );

  // Cancelar: somente publicado → cancelado. F7 transiciona os ingressos na
  // mesma operação (cancelamento atômico) e mapeia a não-cancelabilidade a 409.
  app.post(
    '/organizer/events/:eventId/cancel',
    { preHandler: [authenticate, requireOrganizer, requireEventOwner] },
    async (request, reply) => {
      const event = request.event!;
      try {
        const cancelled = await cancelEvent(event.id);
        return { event: toPublicEvent(cancelled) };
      } catch (err) {
        if (err instanceof EventNotCancellableError) {
          return reply.code(409).send({ error: 'invalid_transition' });
        }
        throw err;
      }
    },
  );
}
