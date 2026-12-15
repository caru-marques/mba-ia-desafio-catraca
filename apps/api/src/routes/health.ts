import { FastifyInstance } from 'fastify';
import { pool } from '../db';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async (_req, reply) => {
    try {
      await pool.query('SELECT 1');
      return {
        status: 'ok',
        db: 'ok',
        service: 'catraca-api',
        ts: new Date().toISOString(),
      };
    } catch (err) {
      reply.code(503);
      return { status: 'degraded', db: 'unavailable' };
    }
  });
}
