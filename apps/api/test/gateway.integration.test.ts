import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { config } from '../src/config';
import {
  getRecordedDecision,
  initiateCharge,
} from '../src/lib/payments';

const PORT = Number(process.env.PORT || 3001);

// Tabela de decisão do gateway (final do cartão). Em `GATEWAY_DELAY_MODE=fast`,
// o delay é determinístico: 10 ms (rápido) ou 20 ms (lento).
const CASES: Array<{ ending: string; approved: boolean; slow: boolean }> = [
  { ending: '0001', approved: true, slow: false },
  { ending: '0002', approved: false, slow: false },
  { ending: '0003', approved: true, slow: true },
  { ending: '0004', approved: false, slow: true },
  { ending: '9999', approved: false, slow: false },
];

async function waitForGatewayHealth(timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${config.gatewayUrl}/health`);
      if (res.ok) return;
    } catch {
      // gateway ainda subindo
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`gateway não respondeu /health em ${timeoutMs}ms (${config.gatewayUrl})`);
}

async function waitForDecision(ticketId: string, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const d = getRecordedDecision(ticketId);
    if (d) return d;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`callback do gateway não chegou a tempo para ${ticketId}`);
}

describe('gateway simulado (integração, GATEWAY_DELAY_MODE=fast)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    await waitForGatewayHealth();
    app = buildApp();
    await app.listen({ port: PORT, host: '0.0.0.0' });
  });

  afterAll(async () => {
    await app.close();
  });

  it('decide pelo final do cartão e entrega a decisão via callback', async () => {
    for (const c of CASES) {
      const ticketId = `tkt_it_${c.ending}_${Date.now()}`;
      const cardNumber = `400000000000${c.ending}`;

      const charge = await initiateCharge(ticketId, cardNumber);
      expect(charge.accepted).toBe(true);
      expect(charge.ticketId).toBe(ticketId);
      expect(charge.approved).toBe(c.approved);
      expect(charge.delayMs).toBe(c.slow ? 20 : 10);

      const decision = await waitForDecision(ticketId);
      expect(decision.approved).toBe(c.approved);
    }
  }, 30000);
});
