# F4 — Gateway Simulado — Spec

> Decisões técnicas da feature. Implementador: F4. Avaliador: agente separado (regra de ouro).
> Regras do brief citadas: **R06**, **R08** (e **R11** para o contrato tardio, finalizado em F7).

## 1. Escopo

F4 entrega a capacidade `payments`: a **decisão assíncrona de pagamento por final do cartão**, feita por um gateway externo simulado, e os **seams no `api`** para iniciar a cobrança e receber a decisão via callback.

F4 **não** implementa o ciclo de vida do ingresso. O modelo de ingresso, a criação da compra, a ocupação de vaga e a transição de status (`pending → confirmed/declined`) são de F3 (Ingressos e Compras). F4 apenas:

- valida o cartão antes de qualquer chamada externa;
- inicia a cobrança no gateway (`POST /charge`);
- recebe a decisão assíncrona (`POST /internal/gateway/callback`) e a encaminha a um **ponto de extensão** que F3 conecta à transição de status.

## 2. Componentes

### 2.1 Gateway simulado (`apps/gateway`)

Container próprio (Node, porta `3002`), já implementado no scaffolding e **adotado como está** por F4 (não foi necessário alterá-lo; ver §6). Exposição:

- `GET /health` → `{ status, service, mode }` (`mode` = `GATEWAY_DELAY_MODE`).
- `POST /charge` com corpo `{ ticketId, cardNumber, callbackUrl }` →
  `202 { accepted:true, ticketId, approved, delayMs }` e, após o atraso, `POST {ticketId, approved}` em `callbackUrl`.
  - Deduplica por `ticketId`: uma única chamada de volta por ingresso.

**Tabela de decisão (final do cartão):**

| Final | Decisão | Atraso (modo normal) | `delayMs` fast |
|-------|---------|----------------------|----------------|
| `0001` | aprovado | 2–5 s | 10 ms |
| `0002` | recusado | 2–5 s | 10 ms |
| `0003` | aprovado | 30–40 s | 20 ms |
| `0004` | recusado | 30–40 s | 20 ms |
| outro | recusado | 2–5 s | 10 ms |

**Atraso configurável:** `GATEWAY_DELAY_MODE=normal` (padrão, o que o avaliador usa) segue a tabela; `GATEWAY_DELAY_MODE=fast` colapsa os atrasos em 10/20 ms para os gates. Os testes automatizados usam `fast`; a verificação das janelas reais (2–5 s / 30–40 s) é feita pelo avaliador em `normal`.

### 2.2 Capability `payments` no `api` (`apps/api`)

Arquivos:

- `apps/api/src/lib/payments.ts` — cliente da cobrança + seam de decisão.
  - `initiateCharge(ticketId, cardNumber): Promise<ChargeResult>` — valida o cartão **antes** de qualquer I/O; se inválido, lança `InvalidCardNumberError` (não chama o gateway). Com cartão válido, faz `POST {gatewayUrl}/charge` com `callbackUrl = {apiCallbackBase}/internal/gateway/callback` e devolve o corpo `202` tipado.
  - `callbackUrl()` — monta a URL de callback a partir de `config.apiCallbackBase`.
  - `handleGatewayDecision(ticketId, approved)` — recebe a decisão e a repassa ao **aplicador** registrado.
  - `setGatewayDecisionApplier(fn)` — **seam para F3**: F3 substitui o aplicador padrão por um que atualiza o status do ingresso (`confirmed`/`declined`).
  - `getRecordedDecision(ticketId)` — decisão já recebida (apenas no modo padrão, em memória, para F4 ser verificável antes de F3).
  - Erros: `InvalidCardNumberError`, `GatewayChargeError`.
- `apps/api/src/routes/payments.ts` — rota `POST /internal/gateway/callback`.
  - Valida `{ ticketId: string, approved: boolean }`; payload inválido → `400 { error: "invalid_request" }`.
  - Válido → chama `handleGatewayDecision` e responde `200 { received:true, ticketId, approved, receivedAt }`.
- `apps/api/src/app.ts` — registra `paymentRoutes` no `buildApp()`.

### 2.3 Validação de cartão

`isValidCardNumber` (regex `/^\d{16}$/`) já existe em `apps/api/src/lib/ids.ts` e é **a** regra de validação do contrato de `payments`. É aplicada em `initiateCharge` (F4) e será aplicada por F3 no fluxo de compra **antes de criar o ingresso**.

## 3. Fluxo assíncrono (R06, R08)

```
F3 cria a compra (status pending) e chama initiateCharge(ticketId, cardNumber)
  ├─ cartão inválido → InvalidCardNumberError → F3 rejeita sem criar ingresso
  └─ cartão válido   → POST {gatewayUrl}/charge {ticketId, cardNumber, callbackUrl}
                           └─ gateway responde 202 imediatamente (a compra já respondeu)
                                  └─ após o atraso da regra, gateway POST {ticketId, approved}
                                          em /internal/gateway/callback
                                              └─ api encaminha ao applier registrado (F3 aplica confirmed/declined)
```

A resposta `202` do gateway inclui `approved` e `delayMs` apenas como observabilidade; a mudança de status do ingresso acontece **somente** no callback (R08). O `api` nunca decide o status por conta própria: apenas entrega `{ticketId, approved}` ao seam.

## 4. Fronteira F4 × F3 (importante)

| Responsabilidade | Dono |
|------------------|------|
| Tabela de decisão + atrasos do gateway | **F4** |
| Entrega do callback `{ticketId, approved}` | **F4** (gateway) / **F4** (rota do `api`) |
| Validação de 16 dígitos | **F4** (helper + cliente) / F3 aplica antes de criar o ingresso |
| Início da cobrança (`initiateCharge`) | **F4** |
| Transição `pending → confirmed/declined` no banco | **F3** (via `setGatewayDecisionApplier`) |
| Modelo de ingresso, vaga, código único, "Meus ingressos" | **F3** |
| Ignorar resposta tardia após cancelamento (R11) | **F7** (revalidando estado no applier) |

O aplicador padrão de F4 **não toca o banco**: apenas grava a decisão em memória (`getRecordedDecision`) para que o callback seja verificável agora. O contrato deixa explícito o que é de F4 e o que F3/F7 finalizam.

## 5. Configuração

`apps/api/src/config.ts` já expõe:

- `gatewayUrl` (`GATEWAY_URL`, padrão `http://localhost:3002`);
- `apiCallbackBase` (`API_CALLBACK_BASE`, padrão `http://localhost:3001`);
- demais chaves não usadas por F4.

No ambiente de gates (`docker-compose.test.yml`), `GATEWAY_URL=http://gateway-test:3002`, `API_CALLBACK_BASE=http://test-runner:3001` e o gateway roda em `GATEWAY_DELAY_MODE=fast`.

## 6. Verificação do gateway existente

O `server.js` do gateway foi revisado e **adotado sem alteração**. Observações registradas (não bloqueiam o contrato):

- A decisão (`approved`) é calculada uma vez; o `delayMs` devolvido no `202` é uma **segunda** chamada a `delayMsFor`, portanto pode diferir do atraso efetivo do `setTimeout` — mas ambos ficam na mesma janela da regra (ex.: 2000–4999 ms), então as janelas documentadas no contrato valem para os dois.
- O `202` expõe `approved` antes do callback. Isso não viola R06/R08: o status do ingresso continua sendo aplicado somente no callback.
