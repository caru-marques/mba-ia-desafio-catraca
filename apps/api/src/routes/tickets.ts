import { FastifyInstance } from 'fastify';
import {
  chargeTicket,
  EventNotAvailableError,
  findPublicTicketById,
  listTicketsByParticipant,
  purchaseTicket,
  SoldOutError,
} from '../lib/tickets';
import { InvalidCardNumberError } from '../lib/payments';
import { authenticate } from '../middleware/auth';

/**
 * Rotas da capability `tickets`.
 *
 * `POST /purchases` — compra na vitrine (participante autenticado), 202 pendente.
 * `GET /me/tickets` — "Meus ingressos" do participante (R09).
 *
 * O aplicador da decisão do gateway (`registerTicketDecisionApplier`) é
 * registrado no startup (`server.ts`) e no teste de F3 — não aqui — para não
 * sobrescrever o aplicador padrão (em memória) que o teste de F4 exercita.
 */
export async function ticketRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/purchases',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const body = (request.body ?? {}) as Record<string, unknown>;
      const eventId =
        typeof body.eventId === 'string' ? body.eventId.trim() : '';
      const cardNumber =
        typeof body.cardNumber === 'string' ? body.cardNumber.trim() : '';

      if (eventId === '' || cardNumber === '') {
        return reply.code(400).send({ error: 'invalid_request' });
      }

      let ticket;
      try {
        ticket = await purchaseTicket({
          eventId,
          buyerEmail: request.user!.email,
          cardNumber,
          participantId: request.user!.sub,
        });
      } catch (err) {
        if (err instanceof InvalidCardNumberError) {
          return reply.code(400).send({ error: 'invalid_request' });
        }
        if (err instanceof EventNotAvailableError) {
          return reply.code(404).send({ error: 'event_not_available' });
        }
        if (err instanceof SoldOutError) {
          return reply.code(409).send({ error: 'sold_out' });
        }
        throw err;
      }

      // Dispara a cobrança (fora da transação); a decisão chega depois via callback.
      await chargeTicket(ticket.id, cardNumber);

      const publicTicket = await findPublicTicketById(ticket.id);
      return reply.code(202).send({ ticket: publicTicket });
    },
  );

  app.get(
    '/me/tickets',
    { preHandler: [authenticate] },
    async (request) => {
      const tickets = await listTicketsByParticipant(request.user!.sub);
      return { tickets };
    },
  );
}
