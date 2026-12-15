import { FastifyInstance } from 'fastify';
import { handleGatewayDecision } from '../lib/payments';

interface GatewayCallbackBody {
  ticketId?: unknown;
  approved?: unknown;
}

/**
 * Rotas da capability `payments`.
 *
 * `POST /internal/gateway/callback` é o alvo do callback do gateway simulado:
 * recebe `{ ticketId, approved }` e encaminha ao seam que F3 conecta à
 * transição `pending -> confirmed/declined`.
 */
export async function paymentRoutes(app: FastifyInstance): Promise<void> {
  app.post('/internal/gateway/callback', async (req, reply) => {
    const body = (req.body ?? {}) as GatewayCallbackBody;

    if (typeof body.ticketId !== 'string' || body.ticketId === '') {
      return reply
        .code(400)
        .send({ error: 'invalid_request', detail: 'ticketId is required' });
    }

    if (typeof body.approved !== 'boolean') {
      return reply
        .code(400)
        .send({ error: 'invalid_request', detail: 'approved must be boolean' });
    }

    const decision = await handleGatewayDecision(
      body.ticketId,
      body.approved,
    );

    return reply.code(200).send({ received: true, ...decision });
  });
}
