# Relatório de Avaliação — F4 Gateway Simulado

**Veredito geral: APROVADO**

- Data: 2026-12-15
- Commit avaliado: `e8cc4b0a088c57159057abda2b1bb67ec0e3c7a1`
- Ferramenta: Claude Code (subagente avaliador)
- Modelo: deepseek-v4-pro-claude

---

## Item F4-1 — Tabela de decisão (automático, gates)

**Veredito: ✅ aprovado**

Comando: `make gates`

Saída observada (resumo): os 3 arquivos de teste passaram, 11 testes no total.

```
 ✓ test/ids.test.ts (4 tests) 3ms
 ✓ test/payments.test.ts (6 tests) 26ms
 ✓ test/gateway.integration.test.ts (1 test) 218ms
 Test Files  3 passed (3)
      Tests  11 passed (11)
test-runner-1 exited with code 0
```

O teste de integração percorre a tabela completa e confirma, para cada final, `accepted: true`, `approved` e `delayMs` em `fast` (10/20 ms), além do callback devolvendo o mesmo `approved`. Trechos dos logs do container `gateway-test` (modo `fast`):

```
[gateway] accepted tkt_it_0001_... approved=true delay=10ms
[gateway] accepted tkt_it_0002_... approved=false delay=10ms
[gateway] accepted tkt_it_0003_... approved=true delay=20ms
[gateway] accepted tkt_it_0004_... approved=false delay=20ms
[gateway] accepted tkt_it_9999_... approved=false delay=10ms
```

(O container `gateway-test` encerrou com exit 137 por causa de `--abort-on-container-exit --exit-code-from test-runner`, o que é esperado após a conclusão dos testes; o `test-runner` saiu com código 0.)

## Item F4-2 — Janelas de atraso (manual, modo normal)

**Veredito: ✅ aprovado**

Pré-condição: `make up` (gateway em `GATEWAY_DELAY_MODE=normal`). `GET /health` retornou `{"status":"ok","service":"catraca-gateway","mode":"normal"}`.

Comando (repetido para cada final):

```bash
curl -s -X POST http://localhost:3002/charge \
  -H 'Content-Type: application/json' \
  -d '{"ticketId":"tkt_man_XXXX","cardNumber":"400000000000XXXX","callbackUrl":"http://api:3001/internal/gateway/callback"}'
```

Saída observada:

| Final | Resposta 202 | `approved` esperado | `delayMs` observado | Janela esperada | OK |
|-------|--------------|---------------------|---------------------|------------------|----|
| `0001` | `{"accepted":true,"ticketId":"tkt_man_0001","approved":true,"delayMs":2440}` | `true` | 2440 | 2000 ≤ d < 5000 | ✅ |
| `0002` | `{"accepted":true,"ticketId":"tkt_man_0002","approved":false,"delayMs":3542}` | `false` | 3542 | 2000 ≤ d < 5000 | ✅ |
| `0003` | `{"accepted":true,"ticketId":"tkt_man_0003","approved":true,"delayMs":37541}` | `true` | 37541 | 30000 ≤ d < 40000 | ✅ |
| `0004` | `{"accepted":true,"ticketId":"tkt_man_0004","approved":false,"delayMs":39878}` | `false` | 39878 | 30000 ≤ d < 40000 | ✅ |
| outro (`9999`) | `{"accepted":true,"ticketId":"tkt_man_9999","approved":false,"delayMs":2445}` | `false` | 2445 | 2000 ≤ d < 5000 | ✅ |

## Item F4-3 — Entrega do callback dentro da janela (manual, modo normal)

**Veredito: ✅ aprovado**

Mesma subida (`make up`) e mesmos `POST /charge` do item F4-2, com `callbackUrl` apontando para `http://api:3001/internal/gateway/callback`.

Evidência: logs do gateway (`docker-compose logs --timestamps --no-color gateway`) mostram os 5 callbacks entregues com `-> 200` dentro das janelas, medidos a partir do carimbo de `accepted`:

| Final | `accepted` (UTC) | `callback` (UTC) | Δ (aprox.) | Janela | OK |
|-------|------------------|------------------|------------|--------|----|
| `0001` | 20:31:01.454 | 20:31:05.537 | ~4,1 s | 2–5 s | ✅ (approved=true) |
| `0002` | 20:31:01.480 | 20:31:05.485 | ~4,0 s | 2–5 s | ✅ (approved=false) |
| `9999` | 20:31:01.551 | 20:31:05.848 | ~4,3 s | 2–5 s | ✅ (approved=false) |
| `0003` | 20:31:01.503 | 20:31:33.874 | ~32,4 s | 30–40 s | ✅ (approved=true) |
| `0004` | 20:31:01.527 | 20:31:34.711 | ~33,2 s | 30–40 s | ✅ (approved=false) |

Linhas de log (trecho):

```
[gateway] callback tkt_man_0002 approved=false -> 200
[gateway] callback tkt_man_0001 approved=true -> 200
[gateway] callback tkt_man_9999 approved=false -> 200
[gateway] callback tkt_man_0003 approved=true -> 200
[gateway] callback tkt_man_0004 approved=false -> 200
```

Os logs do `api` confirmam 5 requisições `POST /internal/gateway/callback` recebidas (req-d, req-e, req-f, req-t, req-v). Observação já registrada na spec §6: o `delayMs` devolvido no `202` é uma segunda extração (`delayMsFor`), podendo diferir do `setTimeout` efetivo — ambos, contudo, permanecem na mesma janela da regra (ex.: `0003` com `delayMs=37541` no `202` e atraso efetivo ~32,4 s).

## Item F4-4 — Callback é recebido e encaminhado pelo `api` (automático, gates)

**Veredito: ✅ aprovado**

Comando: `make gates` (testes `gateway.integration.test.ts` e `payments.test.ts`).

Saída observada: `payments.test.ts` (6 testes) valida a rota `POST /internal/gateway/callback`:
- payload válido `{ticketId, approved}` → `200` com `{ received: true, ticketId, approved, receivedAt }`, e `getRecordedDecision(ticketId).approved` igual ao `approved` recebido;
- payload sem `ticketId` (ou vazio) → `400` `{ error: "invalid_request" }`;
- `approved` não booleano (`"yes"`) → `400` `{ error: "invalid_request" }`.

`gateway.integration.test.ts` confirma que, em `fast`, `getRecordedDecision(ticketId).approved` fica igual ao `approved` do cartão para todos os finais.

## Item F4-5 — Cartão fora de 16 dígitos rejeitado antes de criar o ingresso (automático, gates)

**Veredito: ✅ aprovado**

Comando: `make gates` (testes `payments.test.ts` e `ids.test.ts`).

Saída observada:
- `payments.test.ts` — `initiateCharge('tkt_abc', '123')` e `initiateCharge('tkt_abc', '400000000000000')` lançam `InvalidCardNumberError` e o mock de `fetch` **não** é chamado (`expect(fetchMock).not.toHaveBeenCalled()`).
- `ids.test.ts` — `isValidCardNumber('4242424242424242') === true`; `isValidCardNumber('123') === false`; `isValidCardNumber('424242424242424a') === false`.

A validação acontece antes de qualquer I/O no cliente `payments` (a aplicação no fluxo de compra, antes de criar o ingresso, é finalizada por F3 conforme o contrato).

## Item F4-6 — Seam para F3 aplicar `confirmed`/`declined` (inspeção de contrato)

**Veredito: ✅ aprovado**

Comando: leitura de `apps/api/src/lib/payments.ts` e `apps/api/src/routes/payments.ts`.

Evidência observada:
- `setGatewayDecisionApplier(fn)` existe e substitui o aplicador padrão (seam para F3 conectar a transição `pending → confirmed/declined`).
- `handleGatewayDecision(ticketId, approved)` existe e é invocada pela rota de callback.
- O aplicador padrão apenas grava a decisão em memória (`getRecordedDecision`), sem tocar o banco — documentado como responsabilidade de F3 finalizar a transição real.
- `apps/api/src/app.ts` registra `paymentRoutes` no `buildApp()`.

---

## Conclusão

Todos os seis itens do contrato F4 passaram. A tabela de decisão, as janelas de atraso (fast e normal), a entrega assíncrona do callback, a validação de 16 dígitos e o seam de decisão estão implementados conforme o contrato, o PRD (seção 5) e a spec. O `api` recebe e encaminha a decisão corretamente, e o gateway entrega o callback dentro da janela de cada cartão.
