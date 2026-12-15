# Relatório de avaliação — F8 (Painel / Dashboard)

**Veredito geral: APROVADO**

- **Data:** 2026-12-15
- **Commit avaliado:** `d241794380c3baca799bb0ca4f6bf1767ef11893`
- **Commit da feature:** `ca5a05c` (F8: implementa painel)
- **Branch:** `main` (integrada)
- **Ferramenta:** Claude Code (subagente avaliador, contexto vazio e separado do implementador)
- **Modelo:** deepseek-v4-pro-claude

Todos os 5 itens verificáveis do contrato (`features/F8-dashboard/contract.md`) foram exercitados contra o produto subido (stack viva, sem `make up/down/gates`, em coordenação com os avaliadores F5/F6) e a suíte automatizada (lida via `apps/api/test/dashboard.test.ts`; `make gates` executado pelo orquestrador com `exit 0`). Nenhum item reprovou.

---

## Evidências

Ambiente: stack viva (`$API=http://localhost:3001`, `$WEB=http://localhost:3000`). Cookie jars próprios em `/tmp/catraca-f8-*.jar`. Chave de parceiro no header `X-Api-Key`. `FUTURE=$(node -e 'console.log(new Date(Date.now()+30*864e5).toISOString())')` = `2027-01-14T23:06:13.025Z`.

### F8-1 — Gates automatizados — ✅ aprovado

`make gates` executado pelo orquestrador com `exit 0` (64 testes, incluindo `dashboard.test.ts`), não re-executado (coordenação com F5/F6 sobre o mesmo Compose project). A suíte `apps/api/test/dashboard.test.ts` (lida na íntegra) cobre os 4 eixos do contrato:

- `agrega as seis métricas conforme o estado dos ingressos` — insere `confirmed` (com e sem `checked_in`), `pending`, `refunded`, `declined` (ignorado) e espera `{confirmed:3, pending:1, checkedIn:1, availableSeats:0, revenueCents:35000, refunded:1}`.
- `receita usa o preço vigente no momento de cada compra (R03/R12)` — espera `revenueCents:25000`.
- `vagas disponíveis = lotação − (confirmados + pendentes), e zero em cancelado (R05)` — espera `availableSeats:0` antes e depois do cancelamento.
- `escopo de organizador: outro organizador 403, participante 403, visitante 401`.

### F8-2 — Números batem com o estado dos ingressos (R12, F8←F3) — ✅ aprovado

Evento `E=evt_5csb3q` criado e publicado por org-a (lotação 3, R$ 100,00). Fluxo:

```sh
curl -s -b /tmp/catraca-f8-orga.jar -X POST $API/organizer/events \
  -H 'Content-Type: application/json' \
  -d "{\"name\":\"F8 Aval E\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":3,\"priceCents\":10000}"
# → E=evt_5csb3q (draft); publish → 200

# 2 compras a R$ 100,00 via API de parceiro (cartão 0001)
curl -s -H "X-Api-Key: catraca_partner_key_dev_123456" -X POST $API/api/partner/events/$E/purchases \
  -H 'Content-Type: application/json' -d '{"buyerEmail":"f8a@b.c","cardNumber":"4000000000000001"}'
# → {"ticketId":"tkt_yy2kl3","code":"6J478U6B","status":"pending"} HTTP 202
# → {"ticketId":"tkt_o7kkhs","code":"FRGSWNUY","status":"pending"} HTTP 202

# ajusta preço para R$ 150,00 (PATCH priceCents:15000 → 200), compra 1 a R$ 150,00
# → {"ticketId":"tkt_nlq519","code":"YAECQT88","status":"pending"} HTTP 202

# check-in de um dos confirmados + 1 refunded inserido direto no banco
curl -s -b /tmp/catraca-f8-orga.jar -X POST $API/organizer/events/$E/check-in \
  -H 'Content-Type: application/json' -d '{"code":"6J478U6B"}'
# → {"message":"Entrada liberada"} HTTP 200
# INSERT ... status 'refunded' code 'REFC0DE1' → INSERT 0 1
```

Estado no banco (`tickets` de `E`): `6J478U6B` confirmed checked_in=t (10000), `FRGSWNUY` confirmed (10000), `YAECQT88` confirmed (15000), `REFC0DE1` refunded (10000).

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f8-orga.jar $API/organizer/events/$E/dashboard
```

```
{"dashboard":{"confirmed":3,"pending":0,"checkedIn":1,"availableSeats":0,"revenueCents":35000,"refunded":1}}
HTTP 200
```

Confirmados = 3 (inclui o que passou pelo check-in); pendentes = 0; check-ins = 1 (confirmed + `checked_in`); vagas = 0 (lotação 3 − 3 confirmados); receita = 10000 + 10000 + 15000 = 35000 (preço vigente por compra); estornados = 1. Todos os valores batem.

### F8-3 — Receita usa o preço vigente por compra (R03, R12; F8←F2) — ✅ aprovado

Evento `E2=evt_7xo4mt` (lotação 5, R$ 100,00), publicado. Compra 1 a R$ 100,00; PATCH preço para R$ 150,00; compra 1 a R$ 150,00.

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f8-orga.jar $API/organizer/events/$E2/dashboard
```

```
{"dashboard":{"confirmed":2,"pending":0,"checkedIn":0,"availableSeats":3,"revenueCents":25000,"refunded":0}}
HTTP 200
```

`revenueCents = 25000` (o 1º guardou 10000; o 2º, 15000). Depois, novo PATCH para R$ 200,00:

```sh
curl -s -o /dev/null -w 'PATCH HTTP %{http_code}\n' -b /tmp/catraca-f8-orga.jar -X PATCH $API/organizer/events/$E2 \
  -H 'Content-Type: application/json' -d '{"priceCents":20000}'
# PATCH HTTP 200
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f8-orga.jar $API/organizer/events/$E2/dashboard
```

```
{"dashboard":{"confirmed":2,"pending":0,"checkedIn":0,"availableSeats":3,"revenueCents":25000,"refunded":0}}
HTTP 200
```

A mudança posterior de preço **não** alterou a receita dos ingressos já confirmados (permanece 25000).

### F8-4 — Vagas disponíveis conforme R05, inclusive zero em cancelado (R05) — ✅ aprovado

Evento `E3=evt_ahun06` publicado (lotação 2), com 1 `confirmed` (compra via parceiro) + 1 `pending` (inserido direto no banco).

Antes do cancelamento (`lotação 2 − (1+1) = 0`):

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f8-orga.jar $API/organizer/events/$E3/dashboard
```

```
{"dashboard":{"confirmed":1,"pending":1,"checkedIn":0,"availableSeats":0,"revenueCents":10000,"refunded":0}}
HTTP 200
```

Após cancelar:

```sh
curl -s -b /tmp/catraca-f8-orga.jar -X POST $API/organizer/events/$E3/cancel   # → 200, status "cancelled"
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f8-orga.jar $API/organizer/events/$E3/dashboard
```

```
{"dashboard":{"confirmed":1,"pending":1,"checkedIn":0,"availableSeats":0,"revenueCents":10000,"refunded":0}}
HTTP 200
```

`availableSeats:0` e o painel continua acessível ao organizador após o cancelamento (HTTP 200).

### F8-5 — Escopo de organizador (R13) — ✅ aprovado

Contra o evento `E=evt_5csb3q` (de org-a):

```sh
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f8-orgb.jar $API/organizer/events/$E/dashboard
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f8-part.jar $API/organizer/events/$E/dashboard
curl -s -o /dev/null -w '%{http_code}\n' $API/organizer/events/$E/dashboard
```

```
403
403
401
```

Corpos: organizador B → `{"error":"forbidden"}`; participante → `{"error":"forbidden"}`; visitante → `{"error":"unauthorized"}`. Conforme o esperado (`403`, `403`, `401`).

---

## Mapeamento critérios PRD F8 → itens

| Critério PRD F8 | Item(ns) | Veredito |
|-----------------|----------|----------|
| Confirmados = `confirmed`, inclusive os que já passaram pelo check-in | F8-2, F8-1 | ✅ |
| Pendentes = `pending` | F8-2, F8-1 | ✅ |
| Check-ins = `confirmed` que já passaram pelo check-in | F8-2, F8-1 | ✅ |
| Vagas disponíveis = conforme R05 | F8-4, F8-1 | ✅ |
| Receita = soma do valor pago pelos `confirmed`, com o preço vigente no momento de cada compra | F8-3, F8-2, F8-1 | ✅ |
| Estornados = `refunded` | F8-2, F8-1 | ✅ |

Critérios cross-feature cobertos neste contrato:

- **F8 ← F2** (usa lotação/estado do evento; "Vagas disponíveis" conforme R05 e "Receita" com o preço vigente — R03/R12) → F8-3 (preço vigente), F8-4 (R05/cancelado), aprovado.
- **F8 ← F3** (números batem com o estado dos ingressos) → F8-2, aprovado.
- **F8 ← F6** ("Check-ins" conta confirmados que já passaram pelo check-in) → F8-2 (`checkedIn:1` com 1 dos confirmados já checado), F8-1, aprovado.

---

**Veredito final: APROVADO** — nenhum item reprovado. Todos os itens F8-1 a F8-5 do contrato foram exercitados contra o produto subido e a suíte automatizada, com saídas conforme o esperado.
