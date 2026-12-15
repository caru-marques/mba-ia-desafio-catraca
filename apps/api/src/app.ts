import Fastify, { FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { healthRoutes } from './routes/health';
import { authRoutes } from './routes/auth';
import { paymentRoutes } from './routes/payments';
import { eventRoutes } from './routes/events';

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: true });
  app.register(cookie);
  app.register(healthRoutes);
  app.register(authRoutes);
  app.register(eventRoutes);
  app.register(paymentRoutes);
  return app;
}
