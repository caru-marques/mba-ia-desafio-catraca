# F4 — Gateway Simulado — Plano

> Etapas de implementação. Regra de ouro: **quem implementa não avalia** — este plano não inclui relatório de avaliação.

## Etapa 1 — Artefatos (spec, plano, contrato)

- [x] `spec.md` — decisões técnicas (tabela do cartão, atrasos, callback, seams, fronteira F4×F3).
- [x] `plan.md` — este arquivo.
- [x] `contract.md` — pré-requisitos, itens verificáveis (comando/efeito + saída esperada) e mapeamento critério→item.

## Etapa 2 — Capability `payments` no `api`

- [ ] `apps/api/src/lib/payments.ts`:
  - `initiateCharge(ticketId, cardNumber)` com validação de 16 dígitos **antes** de I/O (lança `InvalidCardNumberError`);
  - `callbackUrl()`, `handleGatewayDecision`, `setGatewayDecisionApplier`, `getRecordedDecision`;
  - tipos `ChargeResult`, `GatewayDecision`; erros `InvalidCardNumberError`, `GatewayChargeError`.
- [ ] `apps/api/src/routes/payments.ts`: `POST /internal/gateway/callback` (valida payload, encaminha ao seam).
- [ ] `apps/api/src/app.ts`: registrar `paymentRoutes`.

## Etapa 3 — Testes automatizados (vitest, `app.inject`, gateway em `fast`)

- [ ] `apps/api/test/payments.test.ts` (unitário, `fetch` mockado):
  - cartão inválido → `InvalidCardNumberError` e **nenhuma** chamada ao gateway;
  - cartão válido → POST correto para `/charge` com `{ticketId, cardNumber, callbackUrl}`;
  - gateway fora de 2xx → `GatewayChargeError`;
  - rota de callback via `app.inject()`: payload válido → 200 + decisão registrada; payload inválido → 400.
- [ ] `apps/api/test/gateway.integration.test.ts` (integração, gateway real em `fast`):
  - sobe o `app` em `0.0.0.0:PORT` e aguarda `/health` do gateway;
  - para cada final (`0001`/`0002`/`0003`/`0004`/`9999`): `initiateCharge` → `202.accepted`, `approved` conforme a tabela e `delayMs` 10/20 (categorização rápido/lento);
  - aguarda o callback e confere `getRecordedDecision(ticketId).approved` (entrega assíncrona).
- [ ] `docker-compose.test.yml`: `API_CALLBACK_BASE=http://test-runner:3001` (para o gateway-test alcançar o `test-runner` na rede do compose).

## Etapa 4 — Verificação

- [ ] `make gates` passa (ambiente isolado; gateway em `fast`).
- [ ] Opcional: `make up` + `curl` no gateway (`http://localhost:3002`) para conferir a tabela em modo `normal`.

## Fora do escopo de F4

- Modelo de ingresso, criação da compra, ocupação de vaga, transição de status no banco (F3).
- Ignorar resposta tardia após cancelamento (F7, sobre o seam `setGatewayDecisionApplier`).
