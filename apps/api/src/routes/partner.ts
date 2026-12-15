import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config';
import { isValidCardNumber } from '../lib/ids';
import { InvalidCardNumberError } from '../lib/payments';
import {
  chargeTicket,
  EventNotAvailableError,
  findTicketById,
  listPublishedEventsWithAvailability,
  purchaseTicket,
  SoldOutError,
} from '../lib/tickets';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Guarda da API de parceiros: toda rota exige o cabeçalho `X-Api-Key` com a
 * chave de parceiro. Sem ele ou com chave inválida → `401 {"error":"unauthorized"}`.
 */
async function requirePartnerKey(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  const key = request.headers['x-api-key'];
  if (typeof key !== 'string' || key !== config.partnerApiKey) {
    reply.code(401).send({ error: 'unauthorized' });
    return;
  }
}

/**
 * Rotas da capability `partner-api` (contrato fixo HTTP — F5).
 *
 * As três rotas reusam a capacidade de F3 (`purchaseTicket`, `findTicketById`,
 * `listPublishedEventsWithAvailability`) e apenas expõem a superfície HTTP com
 * a chave e o mapeamento de erros do contrato fixo.
 */
export async function partnerRoutes(app: FastifyInstance): Promise<void> {
  // Eventos à venda (publicados e não cancelados) com `availableSeats` (R02/R05).
  app.get(
    '/api/partner/events',
    { preHandler: [requirePartnerKey] },
    async () => {
      const events = await listPublishedEventsWithAvailability();
      return events.map((e) => ({
        id: e.id,
        name: e.name,
        startsAt: e.startsAt,
        priceCents: e.priceCents,
        availableSeats: e.availableSeats,
      }));
    },
  );

  // Compra de um ingresso. Erros verificados nesta ordem: chave → corpo (422) →
  // evento inexistente/rascunho/cancelado (404) → falta de vaga (409).
  app.post(
    '/api/partner/events/:eventId/purchases',
    { preHandler: [requirePartnerKey] },
    async (request, reply) => {
      const eventId = (request.params as { eventId?: string }).eventId ?? '';
      const body = (request.body ?? {}) as Record<string, unknown>;
      const buyerEmail =
        typeof body.buyerEmail === 'string' ? body.buyerEmail.trim() : '';
      const cardNumber =
        typeof body.cardNumber === 'string' ? body.cardNumber.trim() : '';

      // 422: campo faltando, e-mail mal formado ou cartão sem 16 dígitos.
      if (
        buyerEmail === '' ||
        !EMAIL_RE.test(buyerEmail) ||
        !isValidCardNumber(cardNumber)
      ) {
        return reply.code(422).send({ error: 'invalid_request' });
      }

      let ticket;
      try {
        ticket = await purchaseTicket({
          eventId,
          buyerEmail,
          cardNumber,
          participantId: null,
        });
      } catch (err) {
        if (err instanceof EventNotAvailableError) {
          return reply.code(404).send({ error: 'event_not_available' });
        }
        if (err instanceof SoldOutError) {
          return reply.code(409).send({ error: 'sold_out' });
        }
        if (err instanceof InvalidCardNumberError) {
          return reply.code(422).send({ error: 'invalid_request' });
        }
        throw err;
      }

      // Dispara a cobrança (fora da transação); a decisão chega depois via callback.
      await chargeTicket(ticket.id, cardNumber);

      return reply
        .code(202)
        .send({ ticketId: ticket.id, code: ticket.code, status: ticket.status });
    },
  );

  // Consulta de um ingresso de qualquer canal, com `status` e `checkedIn`.
  app.get(
    '/api/partner/tickets/:ticketId',
    { preHandler: [requirePartnerKey] },
    async (request, reply) => {
      const ticketId = (request.params as { ticketId?: string }).ticketId ?? '';
      const ticket = await findTicketById(ticketId);
      if (!ticket) {
        return reply.code(404).send({ error: 'ticket_not_found' });
      }
      return {
        ticketId: ticket.id,
        code: ticket.code,
        eventId: ticket.event_id,
        status: ticket.status,
        checkedIn: ticket.checked_in,
      };
    },
  );
}
