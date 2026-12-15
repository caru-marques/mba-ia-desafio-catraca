# F7 — Cancelamento — Contrato

> Acordo entre implementador e avaliador. O avaliador exercita os itens abaixo contra o produto subido (`make up`) e os testes automatizados (`make gates`), e registra o veredito com evidência em `features/F7-cancellation/reports/*.md` (nunca editado pós-commit).

## 1. Pré-requisitos de ambiente

1. Docker (Compose) e Node.js 20 LTS disponíveis.
2. Repositório no branch `feat/f7-cancellation` (ou `main` após integração), com o harness da raiz.
3. `make up` sobe db/api/web/gateway, aplica migrations e carrega a seed. Endereços: `$WEB=http://localhost:3000`, `$API=http://localhost:3001`.
4. Credenciais da seed: organizador A `org-a@catraca.test` / `senha-org-a`; organizador B `org-b@catraca.test` / `senha-org-b`; participante `participante@catraca.test` / `senha-participante`. Chave de parceiro: `$KEY=catraca_partner_key_dev_123456`.
5. Itens automatizados: `make gates` (banco `catraca_test`, gateway `fast`).

Convenção de sessão no `curl`: `-c /tmp/catraca-f7-<papel>.jar -b /tmp/catraca-f7-<papel>.jar`. Data futura: `FUTURE=$(node -e 'console.log(new Date(Date.now()+30*864e5).toISOString())')`.

## 2. Itens verificáveis

### F7-1 — Gates automatizados

```sh
make gates
```

Esperado: `exit 0`. A suíte `apps/api/test/cancellation.test.ts` cobre, no mínimo:

- cancelar só `published`; rascunho/cancelado → `EventNotCancellableError` → `409 invalid_transition`;
- `confirmed → refunded` e `pending → cancelled` (e `declined` permanece `declined`);
- resposta tardia do gateway (callback após o cancelamento) **não** muda nenhum status (R11);
- irreversível: após cancelar, editar → `event_cancelled`, publicar/recancelar → `invalid_transition`;
- escopo de organizador (R13).

### F7-2 — Cancelar publicado transiciona os ingressos em ≤ 10 s (R11; F7←F2, F7←F3)

Pré: organizador A cria e publica `E` (lotação 10, R$ 100,00). Compra pela API três ingressos com status distintos:

```sh
curl -s -c /tmp/catraca-f7-orga.jar -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"org-a@catraca.test","password":"senha-org-a"}' >/dev/null

E=$(curl -s -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"Cancelável\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":10,\"priceCents\":10000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
curl -s -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events/$E/publish >/dev/null

# confirmed rápido (0001), declined rápido (0002), pending lento (0003)
T_CONF=$(curl -s -X POST "$API/api/partner/events/$E/purchases" -H "X-Api-Key: $KEY" \
  -H 'Content-Type: application/json' -d '{"buyerEmail":"conf@example.com","cardNumber":"4000000000000001"}' \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).ticketId))')
T_DECL=$(curl -s -X POST "$API/api/partner/events/$E/purchases" -H "X-Api-Key: $KEY" \
  -H 'Content-Type: application/json' -d '{"buyerEmail":"decl@example.com","cardNumber":"4000000000000002"}' \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).ticketId))')
T_PEND=$(curl -s -X POST "$API/api/partner/events/$E/purchases" -H "X-Api-Key: $KEY" \
  -H 'Content-Type: application/json' -d '{"buyerEmail":"pend@example.com","cardNumber":"4000000000000003"}' \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).ticketId))')

sleep 6   # T_CONF confirmado; T_DECL recusado; T_PEND segue pendente (0003 leva 30–40 s)

curl -s -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events/$E/cancel >/dev/null

# status logo após o cancelamento (bem dentro dos 10 s)
curl -s -H "X-Api-Key: $KEY" "$API/api/partner/tickets/$T_CONF"
curl -s -H "X-Api-Key: $KEY" "$API/api/partner/tickets/$T_PEND"
curl -s -H "X-Api-Key: $KEY" "$API/api/partner/tickets/$T_DECL"
```

Esperado: o cancelamento responde `200` com `status:"cancelled"` e `cancelledAt` não-nulo; em seguida, `T_CONF` tem `status:"refunded"`, `T_PEND` tem `status:"cancelled"` e `T_DECL` continua `status:"declined"` — tudo observável imediatamente após o cancelamento (≤ 10 s).

### F7-3 — Irreversível: sai da vitrine/API, não vende, não edita nem republica (R11; F7←F2)

Com `E` já cancelado do item F7-2:

```sh
# sai da vitrine e da listagem da API
curl -s $API/events                                # não contém E
curl -s -H "X-Api-Key: $KEY" "$API/api/partner/events"   # não contém E

# compra recusada → 404 event_not_available
curl -s -w '\nHTTP %{http_code}\n' -X POST "$API/api/partner/events/$E/purchases" \
  -H "X-Api-Key: $KEY" -H 'Content-Type: application/json' \
  -d '{"buyerEmail":"x@example.com","cardNumber":"4000000000000001"}'

# editar → 409 event_cancelled
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f7-orga.jar -X PATCH $API/organizer/events/$E \
  -H 'Content-Type: application/json' -d '{"name":"outro"}'

# republicar → 409 invalid_transition
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events/$E/publish

# recancelar → 409 invalid_transition
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events/$E/cancel

# painel: vagas disponíveis zero em cancelado (R05)
curl -s -b /tmp/catraca-f7-orga.jar $API/organizer/events/$E/dashboard
```

Esperado, na ordem: `404 {"error":"event_not_available"}`; `409 {"error":"event_cancelled"}`; `409 {"error":"invalid_transition"}`; `409 {"error":"invalid_transition"}`; e o painel com `availableSeats:0` (R05) — com `refunded`/`cancelled` refletindo o item F7-2 (ex.: `confirmed:0`, `pending:0`, `refunded:1`).

### F7-4 — Resposta tardia do gateway não muda nenhum status (R11; F7←F4)

Pré: organizador A cria e publica `E3` (lotação 5). Compra `T5` com cartão lento (0003, aprovado em 30–40 s) e `T6` com cartão rápido (0001):

```sh
E3=$(curl -s -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"Tardio\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":5,\"priceCents\":5000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
curl -s -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events/$E3/publish >/dev/null

T5=$(curl -s -X POST "$API/api/partner/events/$E3/purchases" -H "X-Api-Key: $KEY" \
  -H 'Content-Type: application/json' -d '{"buyerEmail":"t5@example.com","cardNumber":"4000000000000003"}' \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).ticketId))')
T6=$(curl -s -X POST "$API/api/partner/events/$E3/purchases" -H "X-Api-Key: $KEY" \
  -H 'Content-Type: application/json' -d '{"buyerEmail":"t6@example.com","cardNumber":"4000000000000001"}' \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).ticketId))')

sleep 6   # T6 confirmado; T5 ainda pendente (resposta de 0003 só em 30–40 s)

# cancela ANTES da resposta do gateway sobre T5
curl -s -b /tmp/catraca-f7-orga.jar -X POST $API/organizer/events/$E3/cancel >/dev/null

# resposta tardia simulada (aprovada) para T5 e para T6 — equivalente ao callback real que chegaria depois
curl -s -X POST $API/internal/gateway/callback -H 'Content-Type: application/json' \
  -d "{\"ticketId\":\"$T5\",\"approved\":true}" >/dev/null
curl -s -X POST $API/internal/gateway/callback -H 'Content-Type: application/json' \
  -d "{\"ticketId\":\"$T6\",\"approved\":true}" >/dev/null

curl -s -H "X-Api-Key: $KEY" "$API/api/partner/tickets/$T5"
curl -s -H "X-Api-Key: $KEY" "$API/api/partner/tickets/$T6"
```

Esperado: logo após cancelar, `T5` está `cancelled` e `T6` está `refunded`; **depois** da resposta tardia (aprovada), ambos continuam **inalterados** — `T5` `cancelled`, `T6` `refunded`. A variante com o gateway real (aguardar os 45 s e conferir que `T5` permanece `cancelled`) é o passo 14 do Fluxo do avaliador; o callback direto acima reproduz o mesmo efeito de forma determinística, sem a espera.

### F7-5 — Escopo de organizador (R13)

```sh
curl -s -c /tmp/catraca-f7-orgb.jar -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"org-b@catraca.test","password":"senha-org-b"}' >/dev/null
curl -s -c /tmp/catraca-f7-part.jar -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"participante@catraca.test","password":"senha-participante"}' >/dev/null

# organizador B tenta cancelar o evento de A
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f7-orgb.jar -X POST $API/organizer/events/$E/cancel
# participante tenta
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f7-part.jar -X POST $API/organizer/events/$E/cancel
# visitante (sem cookie)
curl -s -o /dev/null -w '%{http_code}\n' -X POST $API/organizer/events/$E/cancel
```

Esperado: `403`, `403`, `401`.

## 3. Mapeamento critérios PRD F7 → itens

| Critério PRD F7 | Item(ns) |
|-----------------|----------|
| Organizador cancela evento publicado; irreversível: sai da vitrine/API, não vende mais, não edita nem republica (R11) | F7-2 (cancelar publicado), F7-3 (irreversível), F7-1 |
| Em até 10 segundos, `confirmed → refunded` e `pending → cancelled` (R11) | F7-2, F7-1 |
| Resposta do gateway que chegue depois não muda o status de nenhum ingresso (R11) | F7-4, F7-1 |
| Vagas disponíveis de evento cancelado são zero (R05) | F7-3 (painel `availableSeats:0`), F7-1 |

Critérios cross-feature cobertos neste contrato:

- **F7 ← F2** (cancelamento se aplica a evento publicado e é irreversível — R11) → F7-2 (publicado), F7-3 (vitrine/API/edição/republicação).
- **F7 ← F3** (transiciona `confirmed → refunded` e `pending → cancelled` em ≤ 10 s — R11) → F7-2.
- **F7 ← F4** (resposta tardia do gateway não muda nenhum status — R11) → F7-4.

## 4. O que é de F7 vs. o que F2/F3/F4 fornecem e F5/F6/F8 refletem

- **F7 garante aqui:** o cancelamento atômico (evento + transições dos ingressos), a irreversibilidade operacional (a rota + o estado resultante) e a revalidação do evento no seam de F4 para ignorar a resposta tardia.
- **F2 fornece:** o modelo `events`, a rota `cancel` e o guard de status (`cancelled` é terminal — `event_cancelled`/`invalid_transition`).
- **F3 fornece:** o modelo `tickets` e o guard atômico `WHERE status = 'pending'` que F7 mantém e reforça.
- **F4 fornece:** o seam `setGatewayDecisionApplier` e o callback que F7 passa a revalidar.
- **F5/F6/F8 refletem:** o evento fora da listagem (`event_not_available`), "Evento cancelado" no check-in, Estornados e vagas zero no painel — sem que F7 altere suas superfícies.
