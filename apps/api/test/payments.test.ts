import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { config } from '../src/config';
import {
  callbackUrl,
  getRecordedDecision,
  initiateCharge,
  InvalidCardNumberError,
} from '../src/lib/payments';

describe('payments client (initiateCharge)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejeita cartão fora de 16 dígitos antes de chamar o gateway', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(initiateCharge('tkt_abc', '123')).rejects.toBeInstanceOf(
      InvalidCardNumberError,
    );
    await expect(initiateCharge('tkt_abc', '400000000000000')).rejects.toBeInstanceOf(
      InvalidCardNumberError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posta payload correto no /charge com callback configurado', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        accepted: true,
        ticketId: 'tkt_abc',
        approved: true,
        delayMs: 10,
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await initiateCharge('tkt_abc', '4000000000000001');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${config.gatewayUrl}/charge`);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'content-type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({
      ticketId: 'tkt_abc',
      cardNumber: '4000000000000001',
      callbackUrl: callbackUrl(),
    });
    expect(result.approved).toBe(true);
  });

  it('propaga GatewayChargeError quando o gateway responde fora de 2xx', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 500 }),
    );

    await expect(
      initiateCharge('tkt_abc', '4000000000000001'),
    ).rejects.toThrow(/gateway returned 500/);
  });
});

describe('rota POST /internal/gateway/callback', () => {
  const app = buildApp();

  it('registra a decisão e responde 200 para payload válido', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/internal/gateway/callback',
      payload: { ticketId: 'tkt_xyz', approved: true },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      received: true,
      ticketId: 'tkt_xyz',
      approved: true,
    });
    expect(getRecordedDecision('tkt_xyz')).toMatchObject({
      ticketId: 'tkt_xyz',
      approved: true,
    });
  });

  it('responde 400 quando ticketId falta ou não é string', async () => {
    const missing = await app.inject({
      method: 'POST',
      url: '/internal/gateway/callback',
      payload: { approved: true },
    });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error).toBe('invalid_request');

    const empty = await app.inject({
      method: 'POST',
      url: '/internal/gateway/callback',
      payload: { ticketId: '', approved: true },
    });
    expect(empty.statusCode).toBe(400);
    expect(empty.json().error).toBe('invalid_request');
  });

  it('responde 400 quando approved não é booleano', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/internal/gateway/callback',
      payload: { ticketId: 'tkt_xyz', approved: 'yes' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('invalid_request');
  });
});
