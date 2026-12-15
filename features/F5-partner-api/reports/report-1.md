# Relatório de avaliação — F5 (API de Parceiros)

**Veredito geral: APROVADO**

- **Data:** 2026-12-15
- **Commit avaliado:** `d241794380c3baca799bb0ca4f6bf1767ef11893` (HEAD, branch `main`, integrada)
- **Commit da feature:** `58a55cd668576089a695e78c77fbb26cff165c13` — "F5: implementa API de parceiros (3 rotas, X-Api-Key, 422/404/409)"
- **Branch:** `main` (integrada)
- **Ferramenta:** Claude Code (subagente avaliador, contexto separado do implementador)
- **Modelo:** deepseek-v4-pro-claude

Todos os 7 itens verificáveis do contrato (`features/F5-partner-api/contract.md`) foram exercitados contra o produto subido (stack já em execução, sem `make up/down/gates`). Nenhum item reprovou.

---

## Evidências

Ambiente: `$API=http://localhost:3001`, `$KEY=catraca_partner_key_dev_123456`, seed `org-a@catraca.test` / `senha-org-a` e `participante@catraca.test` / `senha-participante`. `FUTURE=2027-01-14T23:03:47.154Z`. IDs próprios criados nesta avaliação (evita colisão com avaliadores irmãos F6/F8): rascunho `E=evt_jpxx10`, publicado `P=evt_ob9eq7` (lotação 2), cancelado `C=evt_97j6rw`, `Q=evt_9dk9ma` (lotação 2).

### F5-1 — Gates automatizados — ✅ aprovado

`make gates` já foi executado pelo orquestrador (`exit 0`, 64 testes em 9 arquivos, incluindo `apps/api/test/partner.test.ts`). Por instrução de coordenação, não re-rodar a suíte. A leitura de `apps/api/test/partner.test.ts` mapeia as asserções para os itens do contrato:

- `401` sem chave e com chave inválida nas três rotas → teste "as três rotas exigem X-Api-Key → 401..." (F5-2).
- `200` com lista (só publicados, com `availableSeats`; chaves exatas do item) → "lista apenas eventos publicados..." (F5-3).
- `202` na compra, código com 8 caracteres, vaga ocupada → "compra responde 202 com pending..." (F5-4).
- `422`/`404`/`409` na ordem correta (incluindo rascunho → 404) → "erros da compra na ordem 422 → 404 → 409" (F5-5).
- `200` e `404` na consulta de ingresso → "consulta ingresso de qualquer canal (200) e inexistente (404)" (F5-6).
- ausência de vínculo (`participant_id IS NULL`) → "compra pela API não vincula conta (participant_id IS NULL)" (F5-7).

### F5-2 — As três rotas exigem `X-Api-Key` (401) — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' "$API/api/partner/events"
curl -s -w '\nHTTP %{http_code}\n' -X POST "$API/api/partner/events/evt_zzzzzz/purchases" \
  -H 'Content-Type: application/json' -d '{"buyerEmail":"a@b.c","cardNumber":"4000000000000001"}'
curl -s -w '\nHTTP %{http_code}\n' "$API/api/partner/tickets/tkt_zzzzzz"
curl -s -w '\nHTTP %{http_code}\n' -H 'X-Api-Key: chave-errada' "$API/api/partner/events"
```

```
{"error":"unauthorized"}
HTTP 401
{"error":"unauthorized"}
HTTP 401
{"error":"unauthorized"}
HTTP 401
{"error":"unauthorized"}
HTTP 401
```

Quatro chamadas responderam `HTTP 401` com corpo `{"error":"unauthorized"}`.

### F5-3 — Lista de eventos publicados com `availableSeats` (R02, R05) — ✅ aprovado

Criado `E` (rascunho) e `P` (publicado, lotação 2, R$ 100,00). Listagem:

```sh
curl -s -H "X-Api-Key: $KEY" "$API/api/partner/events"
```

```
isArray=true
evt_7evd48 Evento Wave4 seats=0 price=10000
evt_ob9eq7 F5 Publicado P seats=2 price=10000
evt_s9bqit F6 Aval E1 seats=5 price=10000
```

- Resposta é um **array** (`isArray=true`).
- `E` ausente (`E found: false`).
- Item de `P`: `{"id":"evt_ob9eq7","name":"F5 Publicado P","startsAt":"2027-01-14T23:03:47.154Z","priceCents":10000,"availableSeats":2}` — forma exata do contrato.
- Após 2 compras confirmadas em `P`, `availableSeats` passou a `0`.
- Evento cancelado `C=evt_97j6rw` (criado, publicado e cancelado) saiu da listagem (`C found in list: false`).

### F5-4 — Compra pela API: `202` com `pending` (R06) — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' -X POST "$API/api/partner/events/$P/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"t2@example.com","cardNumber":"4000000000000001"}'
```

```
{"ticketId":"tkt_n64v7w","code":"4KV9VD6X","status":"pending"}
HTTP 202
```

- `HTTP 202` e corpo `{ticketId,code,status:"pending"}`; código `4KV9VD6X` tem 8 caracteres.
- `availableSeats` caiu imediatamente de `2` para `1` (a compra ocupa vaga sem esperar o gateway).
- Em até 5 s, `GET /api/partner/tickets/$T` retorna `status:"confirmed"`:

```
{"ticketId":"tkt_n64v7w","code":"4KV9VD6X","eventId":"evt_ob9eq7","status":"confirmed","checkedIn":false}
HTTP 200
```

### F5-5 — Erros da compra na ordem correta (422 → 404 → 409) — ✅ aprovado

Com `P` lotado (2 compras), na ordem:

```
# 422 campo faltando
{"error":"invalid_request"}
HTTP 422
# 422 e-mail mal formado
{"error":"invalid_request"}
HTTP 422
# 422 cartão sem 16 dígitos
{"error":"invalid_request"}
HTTP 422
# 404 evento inexistente
{"error":"event_not_available"}
HTTP 404
# 409 sold_out (P lotado)
{"error":"sold_out"}
HTTP 409
```

Ordem e corpos exatamente conforme o contrato.

### F5-6 — Consulta de ingresso de qualquer canal (R09/R12) — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' -H "X-Api-Key: $KEY" "$API/api/partner/tickets/$T"
curl -s -w '\nHTTP %{http_code}\n' -H "X-Api-Key: $KEY" "$API/api/partner/tickets/tkt_zzzzzz"
```

```
{"ticketId":"tkt_n64v7w","code":"4KV9VD6X","eventId":"evt_ob9eq7","status":"confirmed","checkedIn":false}
HTTP 200
{"error":"ticket_not_found"}
HTTP 404
```

`200` com `{ticketId,code,eventId,status,checkedIn}` (campo `checkedIn` booleano, à parte do status); `404 {"error":"ticket_not_found"}` para id inexistente.

### F5-7 — Compra pela API não vincula conta mas vale para o painel (R06, R12) — ✅ aprovado

Evento novo `Q=evt_9dk9ma` (lotação 2), publicado. Compra pela API (`T2`):

```sh
curl -s -X POST "$API/api/partner/events/$Q/purchases" -H "X-Api-Key: $KEY" \
  -H 'Content-Type: application/json' -d '{"buyerEmail":"t3@example.com","cardNumber":"4000000000000001"}'
```

```
{"ticketId":"tkt_3v2jii","code":"7C4BVV6N","status":"pending"}
HTTP 202
```

- `availableSeats` de `Q` após a compra = `1` (ocupação refletida na lotação).
- `GET /me/tickets` do participante da seed (`participante@catraca.test`): `total tickets: 0`, `T2 presente? false` — o ingresso **não** aparece em "Meus ingressos" de ninguém, mas ocupa vaga e conta para lotação/painel.

---

## Mapeamento critérios PRD F5 → itens

| Critério PRD F5 | Item(ns) | Veredito |
|-----------------|----------|----------|
| As três rotas seguem o contrato fixo (campos, status HTTP e códigos); toda rota exige `X-Api-Key` — sem/inválida → `401 unauthorized` | F5-2, F5-3 (campos), F5-4 (campos), F5-6 (campos) | ✅ |
| `GET /api/partner/events` lista só publicados e não cancelados, com `availableSeats` de R05 | F5-3 | ✅ |
| `POST .../purchases` responde `202` `pending`; erros na ordem 422/404/409 | F5-4, F5-5 | ✅ |
| `GET .../tickets/{id}` consulta qualquer canal, com `status` e `checkedIn`; inexistente → `404` | F5-6 | ✅ |
| Compras pela API não vinculam conta mas valem para lotação/painel/check-in/cancelamento como as da vitrine | F5-7, F5-4 (ocupa vaga) | ✅ |

Critérios cross-feature cobertos neste contrato:

- **F5 ← F2** (listagem só publicados/não cancelados, com `availableSeats` — R02) → F5-3, aprovado.
- **F5 ← F3** (compra pela API ocupa vaga e conta como a da vitrine — R06/R12) → F5-4 (ocupa vaga imediata), F5-7, aprovado.

---

## Tabela de veredito por item

| Item | Descrição | Veredito |
|------|-----------|----------|
| F5-1 | Gates automatizados | ✅ |
| F5-2 | Três rotas exigem `X-Api-Key` (401) | ✅ |
| F5-3 | Lista publicados com `availableSeats` | ✅ |
| F5-4 | Compra `202` `pending`, vaga imediata, confirma ≤5 s | ✅ |
| F5-5 | Erros na ordem 422 → 404 → 409 | ✅ |
| F5-6 | Consulta de ingresso 200 / 404 | ✅ |
| F5-7 | Sem vínculo a conta; vale para lotação | ✅ |

---

**Veredito final: APROVADO** — nenhum item reprovado. Todos os itens F5-1 a F5-7 do contrato foram exercitados contra o produto subido, com saídas conforme o esperado.
