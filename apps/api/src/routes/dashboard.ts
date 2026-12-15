import { FastifyInstance } from 'fastify';
import { computeDashboard } from '../lib/dashboard';
import {
  authenticate,
  requireEventOwner,
  requireOrganizer,
} from '../middleware/auth';

/**
 * Rota da capability `dashboard` (F8).
 *
 * `GET /organizer/events/:eventId/dashboard` — o organizador dono vê as seis
 * métricas de R12 do evento, contando as vendas da vitrine e da API.
 */
export async function dashboardRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/organizer/events/:eventId/dashboard',
    { preHandler: [authenticate, requireOrganizer, requireEventOwner] },
    async (request) => {
      const dashboard = await computeDashboard(request.event!);
      return { dashboard };
    },
  );
}
