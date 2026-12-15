import Fastify, { FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { healthRoutes } from './routes/health';
import { authRoutes } from './routes/auth';
import { paymentRoutes } from './routes/payments';
import { eventRoutes } from './routes/events';
import { ticketRoutes } from './routes/tickets';
import { partnerRoutes } from './routes/partner';
import { checkinRoutes } from './routes/checkin';
import { dashboardRoutes } from './routes/dashboard';

export function buildApp(): FastifyInstance {
  const app = Fastify({ logger: true });
  app.register(cookie);
  app.register(healthRoutes);
  app.register(authRoutes);
  app.register(eventRoutes);
  app.register(paymentRoutes);
  app.register(ticketRoutes);
  app.register(partnerRoutes);
  app.register(checkinRoutes);
  app.register(dashboardRoutes);
  return app;
}
