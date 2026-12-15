# Relatório de avaliação — F7 (Cancelamento)

**Veredito geral: APROVADO**

- **Data:** 2026-12-15
- **Commit avaliado:** `7b828b73fd699fc9939d46afeec15192603029f1`
- **Branch:** `feat/f7-cancellation`
- **Ferramenta:** Claude Code (subagente avaliador, contexto vazio e separado do implementador)
- **Modelo:** deepseek-v4-pro-claude

Todos os 5 itens verificáveis do contrato (`features/F7-cancellation/contract.md`) foram exercitados: `make gates` (F7-1) e o produto subido via `make up` (F7-2 a F7-5), com `make down` ao final. Nenhum item reprovou.

---

## Evidências

Ambiente: `$API=http://localhost:3001`, `$WEB=http://localhost:3000`, chave de parceiro `catraca_partner_key_dev_123456` no header `X-Api-Key`. Cookie jars próprios em `/tmp/catraca-f7-*.jar`. `FUTURE` = `2027-01-14T23:35:14.537Z` (30 dias à frente).

### F7-1 — Gates automatizados — ✅ aprovado

`make gates` executado com `exit 0` (10 test files / 71 tests passed). A suíte `apps/api/test/cancellation.test.ts` está entre os arquivos executados e cobre os eixos exigidos pelo contrato:

- `cancelar publicado transiciona confirmed→refunded, pending→cancelled e mantém declined (R11)` — espera `200` com `status:"cancelled"` e `cancelledAt` truthy; depois `confirmed→refunded`, `pending→cancelled`, `declined` mantido.
- `só published é cancelável: rascunho e já cancelado → 409 invalid_transition` — espera `{error:'invalid_transition'}`.
- `irreversível: editar → event_cancelled; publicar e recancelar → invalid_transition (R11)` — espera `409 event_cancelled` e `409 invalid_transition`.
- `resposta tardia do gateway não muda nenhum status após o cancelamento (R11)` — espera `pending` e `confirmed` permanecerem `cancelled`/`refunded` após callback tardio.
- `revalida o evento no seam: ingresso pendente de evento cancelado não é confirmado (R11)` — espera `pending` permanecer `pending`.
- `painel de evento cancelado tem vagas zero e reflete o estorno (R05)` — espera `{confirmed:0, pending:0, refunded:1, availableSeats:0}`.
- `escopo de organizador (R13): outro organizador 403, participante 403, visitante 401`.

Saída final do runner: `Test Files 10 passed (10)`; `Tests 71 passed (71)`; `test-runner-1 exited with code 0`.

### F7-2 — Cancelar publicado transiciona os ingressos em ≤ 10 s (R11; F7←F2, F7←F3) — ✅ aprovado

Evento `E=evt_25pgj3` criado e publicado por org-a (lotação 10, R$ 100,00). Três compras via API de parceiro: `T_CONF=tkt_1ntify` (cartão `0001`), `T_DECL=tkt_fjkv2u` (cartão `0002`), `T_PEND=tkt_zsnxh7` (cartão `0003`, lento). Após `sleep 6`, cancelamento:

```sh
curl -s -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events/$E/cancel
```

```
{"event":{"id":"evt_25pgj3","organizerId":"usr_org_a","name":"Cancelável","startsAt":"2027-01-14T23:35:14.537Z","location":"L","capacity":10,"priceCents":10000,"status":"cancelled","createdAt":"2026-12-15T23:35:14.678Z","publishedAt":"2026-12-15T23:35:14.724Z","cancelledAt":"2026-12-15T23:35:20.908Z"}}
```

HTTP 200, `status:"cancelled"` e `cancelledAt` não-nulo. Status dos ingressos logo após o cancelamento:

```
T_CONF: {"ticketId":"tkt_1ntify","code":"236DSBVH","eventId":"evt_25pgj3","status":"refunded","checkedIn":false}
T_PEND: {"ticketId":"tkt_zsnxh7","code":"U4T9DHM5","eventId":"evt_25pgj3","status":"cancelled","checkedIn":false}
T_DECL: {"ticketId":"tkt_fjkv2u","code":"VS6G3SSR","eventId":"evt_25pgj3","status":"declined","checkedIn":false}
```

`confirmed → refunded` (`T_CONF`), `pending → cancelled` (`T_PEND`), `declined` mantido (`T_DECL`) — tudo observável imediatamente após o cancelamento (bem dentro dos 10 s).

### F7-3 — Irreversível: sai da vitrine/API, não vende, não edita nem republica (R11; F7←F2) — ✅ aprovado

Contra o evento `E=evt_25pgj3` já cancelado do item F7-2:

```sh
curl -s $API/events                                    # → {"events":[]}
curl -s -H "X-Api-Key: $KEY" "$API/api/partner/events" # → []
```

Nenhuma das listagens contém `E`.

```sh
# compra recusada
curl -s -w '\nHTTP %{http_code}\n' -X POST "$API/api/partner/events/$E/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"x@example.com","cardNumber":"4000000000000001"}'
# → {"error":"event_not_available"}
# → HTTP 404

# editar
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f7-orga.jar -X PATCH $API/organizer/events/$E \
  -H 'Content-Type: application/json' -d '{"name":"outro"}'
# → {"error":"event_cancelled"}
# → HTTP 409

# republicar
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events/$E/publish
# → {"error":"invalid_transition"}
# → HTTP 409

# recancelar
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events/$E/cancel
# → {"error":"invalid_transition"}
# → HTTP 409

# painel
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f7-orga.jar $API/organizer/events/$E/dashboard
# → {"dashboard":{"confirmed":0,"pending":0,"checkedIn":0,"availableSeats":0,"revenueCents":0,"refunded":1}}
# → HTTP 200
```

Na ordem esperada: `404 event_not_available`, `409 event_cancelled`, `409 invalid_transition`, `409 invalid_transition` e painel com `availableSeats:0` e `refunded:1` (o estorno de `T_CONF` do F7-2). Conforme o esperado.

### F7-4 — Resposta tardia do gateway não muda nenhum status (R11; F7←F4) — ✅ aprovado

Evento `E3=evt_g9y0x3` criado e publicado (lotação 5). Compra `T5=tkt_69qmxj` (cartão lento `0003`) e `T6=tkt_ezz9yi` (cartão rápido `0001`). Após `sleep 6`, antes do cancelamento: `T5` `pending`, `T6` `confirmed`.

Cancelamento antes da resposta do gateway sobre `T5`:

```sh
curl -s -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events/$E3/cancel
# → HTTP 200, {"event":{...,"status":"cancelled",...,"cancelledAt":"2026-12-15T23:36:06.423Z"}}
```

Status logo após cancelar: `T5` `cancelled`, `T6` `refunded`. Depois, resposta tardia simulada (aprovada) para ambos:

```sh
curl -s -X POST $API/internal/gateway/callback -H 'Content-Type: application/json' \
  -d "{\"ticketId\":\"$T5\",\"approved\":true}"
# → {"received":true,"ticketId":"tkt_69qmxj","approved":true,"receivedAt":"2026-12-15T23:36:06.523Z"} HTTP 200
curl -s -X POST $API/internal/gateway/callback -H 'Content-Type: application/json' \
  -d "{\"ticketId\":\"$T6\",\"approved\":true}"
# → {"received":true,"ticketId":"tkt_ezz9yi","approved":true,"receivedAt":"2026-12-15T23:36:06.553Z"} HTTP 200
```

Status após a resposta tardia (aprovada):

```
T5: {"ticketId":"tkt_69qmxj","code":"HUYYLVG7","eventId":"evt_g9y0x3","status":"cancelled","checkedIn":false}
T6: {"ticketId":"tkt_ezz9yi","code":"F9A94RNC","eventId":"evt_g9y0x3","status":"refunded","checkedIn":false}
```

Ambos permanecem inalterados: `T5` `cancelled`, `T6` `refunded` — a resposta tardia aprovada não confirmou nenhum ingresso.

### F7-5 — Escopo de organizador (R13) — ✅ aprovado

Contra o evento `E=evt_25pgj3` (de org-a), com org-b e participante logados:

```sh
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f7-orgb.jar -X POST $API/organizer/events/$E/cancel
# → 403  body: {"error":"forbidden"}
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f7-part.jar -X POST $API/organizer/events/$E/cancel
# → 403  body: {"error":"forbidden"}
curl -s -o /dev/null -w '%{http_code}\n' -X POST $API/organizer/events/$E/cancel
# → 401  body: {"error":"unauthorized"}
```

Conforme o esperado: `403`, `403`, `401`.

---

## Mapeamento critérios PRD F7 → itens

| Critério PRD F7 | Item(ns) | Veredito |
|-----------------|----------|----------|
| Organizador cancela evento publicado; irreversível: sai da vitrine/API, não vende mais, não edita nem republica (R11) | F7-2, F7-3, F7-1 | ✅ |
| Em até 10 segundos, `confirmed → refunded` e `pending → cancelled` (R11) | F7-2, F7-1 | ✅ |
| Resposta do gateway que chegue depois não muda o status de nenhum ingresso (R11) | F7-4, F7-1 | ✅ |
| Vagas disponíveis de evento cancelado são zero (R05) | F7-3, F7-1 | ✅ |

Critérios cross-feature cobertos neste contrato:

- **F7 ← F2** (cancelamento se aplica a evento publicado e é irreversível — R11) → F7-2 (publicado), F7-3 (vitrine/API/edição/republicação), aprovado.
- **F7 ← F3** (transiciona `confirmed → refunded` e `pending → cancelled` em ≤ 10 s — R11) → F7-2, aprovado.
- **F7 ← F4** (resposta tardia do gateway não muda nenhum status — R11) → F7-4, aprovado.

---

**Veredito final: APROVADO** — nenhum item reprovado. Todos os itens F7-1 a F7-5 do contrato foram exercitados contra o produto subido (`make up`) e a suíte automatizada (`make gates`, exit 0), com saídas conforme o esperado. `make down` executado ao final.
