import Fastify, { FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { healthRoutes } from './routes/health';
import { paymentRoutes } from './routes/payments';

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: true });
  app.register(cookie);
  app.register(healthRoutes);
  app.register(paymentRoutes);
  return app;
}
