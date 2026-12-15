import { FastifyInstance } from 'fastify';
import { checkIn } from '../lib/checkin';
import {
  authenticate,
  requireEventOwner,
  requireOrganizer,
} from '../middleware/auth';

/**
 * Rota da capability `check-in` (F6).
 *
 * `POST /organizer/events/:eventId/check-in` — o organizador dono informa um
 * código e recebe a mensagem de R10, na ordem exata. As mensagens são desfechos
 * de negócio (não erros HTTP), por isso respondem `200 { message }`.
 */
export async function checkinRoutes(app: FastifyInstance): Promise<void> {
  app.post(
    '/organizer/events/:eventId/check-in',
    { preHandler: [authenticate, requireOrganizer, requireEventOwner] },
    async (request, reply) => {
      const event = request.event!;
      const body = (request.body ?? {}) as Record<string, unknown>;
      const code =
        typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';

      if (code === '') {
        return reply.code(400).send({ error: 'invalid_request' });
      }

      const message = await checkIn(event, code);
      return { message };
    },
  );
}
