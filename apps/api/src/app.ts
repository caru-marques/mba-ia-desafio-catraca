import Fastify, { FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { healthRoutes } from './routes/health';

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: true });
  app.register(cookie);
  app.register(healthRoutes);
  return app;
}
