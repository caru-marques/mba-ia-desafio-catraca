'use strict';

const http = require('http');
const { URL } = require('url');

const PORT = Number(process.env.PORT || 3002);
// 'fast' acelera os atrasos (usado nos gates); 'normal' segue a regra do cartão.
const DELAY_MODE = process.env.GATEWAY_DELAY_MODE || 'normal';

/**
 * Regra de decisão do gateway simulado (final do número do cartão):
 *   0001 -> aprova em 2-5s
 *   0002 -> recusa em 2-5s
 *   0003 -> aprova em 30-40s
 *   0004 -> recusa em 30-40s
 *   outro -> recusa em 2-5s
 */
function decisionFor(cardNumber) {
  const ending = String(cardNumber).slice(-4);
  if (ending === '0001') return { approved: true, slow: false };
  if (ending === '0002') return { approved: false, slow: false };
  if (ending === '0003') return { approved: true, slow: true };
  if (ending === '0004') return { approved: false, slow: true };
  return { approved: false, slow: false };
}

function delayMsFor(slow) {
  if (DELAY_MODE === 'fast') return slow ? 20 : 10;
  if (slow) return 30000 + Math.floor(Math.random() * 10000);
  return 2000 + Math.floor(Math.random() * 3000);
}

// Deduplica por ticketId: uma única chamada de volta por ingresso.
const scheduled = new Map();

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1e6) reject(new Error('body too large'));
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function json(res, code, payload) {
  res.writeHead(code, { 'content-type': 'application/json' });
  res.end(JSON.stringify(payload));
}

async function deliverCallback(ticketId, approved, callbackUrl) {
  try {
    const res = await fetch(callbackUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ticketId, approved }),
    });
    console.log(`[gateway] callback ${ticketId} approved=${approved} -> ${res.status}`);
  } catch (err) {
    console.error(`[gateway] callback failed ${ticketId}: ${err.message}`);
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET' && url.pathname === '/health') {
    return json(res, 200, {
      status: 'ok',
      service: 'catraca-gateway',
      mode: DELAY_MODE,
    });
  }

  if (req.method === 'POST' && url.pathname === '/charge') {
    let body;
    try {
      body = JSON.parse((await readBody(req)) || '{}');
    } catch {
      return json(res, 400, { error: 'invalid body' });
    }

    const { ticketId, cardNumber, callbackUrl } = body;
    if (!ticketId || !cardNumber || !callbackUrl) {
      return json(res, 400, {
        error: 'ticketId, cardNumber and callbackUrl are required',
      });
    }

    const { approved, slow } = decisionFor(String(cardNumber));

    if (!scheduled.has(ticketId)) {
      scheduled.set(ticketId, { approved });
      const delay = delayMsFor(slow);
      setTimeout(() => {
        scheduled.delete(ticketId);
        deliverCallback(ticketId, approved, callbackUrl);
      }, delay);
      console.log(
        `[gateway] accepted ${ticketId} approved=${approved} delay=${delay}ms`,
      );
    }

    return json(res, 202, {
      accepted: true,
      ticketId,
      approved,
      delayMs: delayMsFor(slow),
    });
  }

  return json(res, 404, { error: 'not found' });
});

server.listen(PORT, '0.0.0.0', () =>
  console.log(`[gateway] listening :${PORT} mode=${DELAY_MODE}`),
);
