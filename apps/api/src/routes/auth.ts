import { FastifyInstance } from 'fastify';
import { pool } from '../db';
import {
  COOKIE_NAME,
  hashPassword,
  signToken,
  TokenPayload,
  verifyPassword,
} from '../lib/auth';
import { newUserId } from '../lib/ids';
import { findUserByEmail, findUserById, toPublicUser } from '../lib/users';
import {
  authenticate,
  requireEventOwner,
  requireOrganizer,
} from '../middleware/auth';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 6;
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 dias

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/auth/signup', async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const name = body.name;
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = body.password;
    const role = body.role;

    if (
      !isNonEmptyString(name) ||
      !EMAIL_RE.test(email) ||
      typeof password !== 'string' ||
      password.length < MIN_PASSWORD_LENGTH
    ) {
      return reply.code(400).send({ error: 'invalid_request' });
    }

    // Organizadores não se cadastram pelo produto: só existe signup de participante.
    if (role !== undefined && role !== 'participant') {
      return reply.code(400).send({ error: 'invalid_request' });
    }

    const existing = await findUserByEmail(email);
    if (existing) {
      return reply.code(409).send({ error: 'email_in_use' });
    }

    const id = newUserId();
    const passwordHash = await hashPassword(password);
    await pool.query(
      `INSERT INTO users (id, email, password_hash, name, role)
       VALUES ($1, $2, $3, $4, 'participant')`,
      [id, email, passwordHash, name.trim()],
    );

    const created = await findUserById(id);
    return reply.code(201).send({ user: toPublicUser(created!) });
  });

  app.post('/auth/login', async (request, reply) => {
    const body = (request.body ?? {}) as Record<string, unknown>;
    const email =
      typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = body.password;

    if (!EMAIL_RE.test(email) || typeof password !== 'string' || password.length === 0) {
      return reply.code(400).send({ error: 'invalid_request' });
    }

    const user = await findUserByEmail(email);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return reply.code(401).send({ error: 'invalid_credentials' });
    }

    const payload: TokenPayload = { sub: user.id, email: user.email, role: user.role };
    const token = signToken(payload);
    reply.setCookie(COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_MAX_AGE_SECONDS,
      secure: false,
    });

    return { user: toPublicUser(user) };
  });

  app.post('/auth/logout', async (_request, reply) => {
    reply.clearCookie(COOKIE_NAME, { path: '/' });
    return reply.code(204).send();
  });

  app.get(
    '/auth/me',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const user = await findUserById(request.user!.sub);
      if (!user) {
        return reply.code(401).send({ error: 'unauthorized' });
      }
      return { user: toPublicUser(user) };
    },
  );

  app.get(
    '/organizer/area',
    { preHandler: [authenticate, requireOrganizer] },
    async (request, reply) => {
      const user = await findUserById(request.user!.sub);
      if (!user) {
        return reply.code(401).send({ error: 'unauthorized' });
      }
      return { user: toPublicUser(user) };
    },
  );

  app.get(
    '/organizer/events/:eventId',
    { preHandler: [authenticate, requireOrganizer, requireEventOwner] },
    async (request) => {
      const event = request.event!;
      return { event: { id: event.id, name: event.name, status: event.status } };
    },
  );
}
