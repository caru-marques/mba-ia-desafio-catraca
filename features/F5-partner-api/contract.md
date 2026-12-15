# F5 — API de Parceiros — Contrato

> Acordo entre implementador e avaliador. O avaliador exercita os itens abaixo contra o produto subido (`make up`) e os testes automatizados (`make gates`), e registra o veredito com evidência em `features/F5-partner-api/reports/*.md` (nunca editado pós-commit).

## 1. Pré-requisitos de ambiente

1. Docker (Compose) e Node.js LTS disponíveis.
2. Repositório no branch `feat/f5-partner-api` (ou `main` após integração), com o harness da raiz.
3. `make up` sobe db/api/web/gateway, aplica migrations e carrega a seed. Endereços: `$WEB=http://localhost:3000`, `$API=http://localhost:3001`.
4. Chave de parceiro: `$KEY=catraca_partner_key_dev_123456` (cabeçalho `X-Api-Key`).
5. Itens automatizados: `make gates` roda a suíte vitest em ambiente isolado (banco `catraca_test`).

Convenção: `FUTURE=$(node -e 'console.log(new Date(Date.now()+30*864e5).toISOString())')`.

## 2. Itens verificáveis

### F5-1 — Gates automatizados

```sh
make gates
```

Esperado: `exit 0`. A suíte `apps/api/test/partner.test.ts` cobre, no mínimo: `401` sem chave e com chave inválida nas três rotas; `200` com a lista de eventos (só publicados, com `availableSeats`); `202` na compra; `422`/`404`/`409` na ordem correta; `200` e `404` na consulta de ingresso; e que a compra pela API não vincula conta (`participant_id IS NULL`).

### F5-2 — As três rotas exigem `X-Api-Key` (401)

```sh
# sem cabeçalho
curl -s -w '\nHTTP %{http_code}\n' "$API/api/partner/events"
curl -s -w '\nHTTP %{http_code}\n' -X POST "$API/api/partner/events/evt_zzzzzz/purchases" \
  -H 'Content-Type: application/json' -d '{"buyerEmail":"a@b.c","cardNumber":"4000000000000001"}'
curl -s -w '\nHTTP %{http_code}\n' "$API/api/partner/tickets/tkt_zzzzzz"

# chave inválida
curl -s -w '\nHTTP %{http_code}\n' -H 'X-Api-Key: chave-errada' "$API/api/partner/events"
```

Esperado: as quatro chamadas respondem `HTTP 401` com corpo `{"error":"unauthorized"}`.

### F5-3 — Lista de eventos publicados com `availableSeats` (R02, R05)

Pré: como organizador A, criar `E` (rascunho), criar `P` e publicar (lotação 2, R$ 100,00).

```sh
curl -s -H "X-Api-Key: $KEY" "$API/api/partner/events"
```

Esperado: `HTTP 200`, um **array** que **não** contém `E` (rascunho) e contém `P` com a forma `{"id":"evt_...","name":"...","startsAt":"...","priceCents":10000,"availableSeats":2}`. Após 2 compras confirmadas, `availableSeats` passa a `0`. Um evento cancelado também sai da listagem.

### F5-4 — Compra pela API: `202` com `pending` (R06)

```sh
curl -s -w '\nHTTP %{http_code}\n' -X POST "$API/api/partner/events/$P/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"t2@example.com","cardNumber":"4000000000000001"}'
```

Esperado: `HTTP 202` e corpo `{"ticketId":"tkt_...","code":"<8 chars>","status":"pending"}`. O código é único e fixo. `GET /api/partner/events` passa a mostrar `availableSeats` reduzido (a compra já ocupa vaga, sem esperar o gateway). Em até 5 s, `GET /api/partner/tickets/$T` mostra `status:"confirmed"`.

### F5-5 — Erros da compra na ordem correta (422 → 404 → 409)

```sh
# 422: corpo inválido (campo faltando / e-mail mal formado / cartão sem 16 dígitos)
curl -s -w '\nHTTP %{http_code}\n' -X POST "$API/api/partner/events/$P/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d '{"cardNumber":"4000000000000001"}'
curl -s -w '\nHTTP %{http_code}\n' -X POST "$API/api/partner/events/$P/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d '{"buyerEmail":"nao-e-email","cardNumber":"4000000000000001"}'
curl -s -w '\nHTTP %{http_code}\n' -X POST "$API/api/partner/events/$P/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d '{"buyerEmail":"a@b.c","cardNumber":"123"}'

# 404: evento inexistente / rascunho / cancelado
curl -s -w '\nHTTP %{http_code}\n' -X POST "$API/api/partner/events/evt_zzzzzz/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d '{"buyerEmail":"a@b.c","cardNumber":"4000000000000001"}'

# 409: falta de vaga (evento lotado)
curl -s -w '\nHTTP %{http_code}\n' -X POST "$API/api/partner/events/$P/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' -d '{"buyerEmail":"a@b.c","cardNumber":"4000000000000001"}'
```

Esperado, na ordem: `422 {"error":"invalid_request"}` (×3), `404 {"error":"event_not_available"}`, `409 {"error":"sold_out"}` (com `$P` lotado).

### F5-6 — Consulta de ingresso de qualquer canal (R09/R12)

```sh
curl -s -w '\nHTTP %{http_code}\n' -H "X-Api-Key: $KEY" "$API/api/partner/tickets/$T"
curl -s -w '\nHTTP %{http_code}\n' -H "X-Api-Key: $KEY" "$API/api/partner/tickets/tkt_zzzzzz"
```

Esperado: `200` com `{"ticketId":"tkt_...","code":"...","eventId":"...","status":"...","checkedIn":false}` (o campo `checkedIn` é booleano, à parte do status); e `404 {"error":"ticket_not_found"}` para o id inexistente.

### F5-7 — Compra pela API não vincula conta mas vale para o painel (R06, R12)

```sh
# compra pela API
T2=$(curl -s -X POST "$API/api/partner/events/$P/purchases" -H "X-Api-Key: $KEY" \
  -H 'Content-Type: application/json' -d '{"buyerEmail":"t3@example.com","cardNumber":"4000000000000001"}' \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).ticketId))')
# o participante da seed NÃO vê esse ingresso
curl -s -c /tmp/catraca-f5-part.jar -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"participante@catraca.test","password":"senha-participante"}' >/dev/null
curl -s -b /tmp/catraca-f5-part.jar $API/me/tickets
```

Esperado: `T2` é criado (`202`) e **não** aparece em `GET /me/tickets` do participante (lista vazia ou sem `T2`). Porém o ingresso existe e conta na lotação (`availableSeats` reflete a ocupação) e no painel (F8) como os da vitrine.

## 3. Mapeamento critérios PRD F5 → itens

| Critério PRD F5 | Item(ns) |
|-----------------|----------|
| As três rotas seguem o contrato fixo (campos, status HTTP e códigos); toda rota exige `X-Api-Key` — sem/inválida → `401 unauthorized` | F5-2, F5-3 (campos), F5-4 (campos), F5-6 (campos) |
| `GET /api/partner/events` lista só publicados e não cancelados, com `availableSeats` de R05 | F5-3 |
| `POST .../purchases` responde `202` `pending`; erros na ordem 422/404/409 | F5-4, F5-5 |
| `GET .../tickets/{id}` consulta qualquer canal, com `status` e `checkedIn`; inexistente → `404` | F5-6 |
| Compras pela API não vinculam conta mas valem para lotação/painel/check-in/cancelamento como as da vitrine | F5-7, F5-4 (ocupa vaga) |

Critérios cross-feature cobertos neste contrato:

- **F5 ← F2** (listagem só publicados/não cancelados, com `availableSeats` — R02) → F5-3.
- **F5 ← F3** (compra pela API ocupa vaga e conta como a da vitrine — R06/R12) → F5-4 (ocupa vaga imediata), F5-7.

## 4. O que é de F5 vs. o que F3/F7 finalizam

- **F5 garante aqui:** as três rotas, o guard `X-Api-Key`, o mapeamento dos erros tipados de F3 (`EventNotAvailableError`/`SoldOutError`/`InvalidCardNumberError`) para `404/409/422` do contrato fixo, e o formato exato dos corpos.
- **F3 entrega:** `purchaseTicket` (ocupação de vaga sob R07, criação do ingresso, snapshot do preço) e `findTicketById`/`listPublishedEventsWithAvailability`.
- **F4/F3 finalizam:** a transição assíncrona `pending → confirmed/declined` via callback.
