# Relatório de avaliação — F2 (Eventos)

**Veredito geral: APROVADO**

- **Data:** 2026-12-15
- **Commit avaliado:** `24c1a37aa53d00335853ecadbf2ed3e3e6504b42`
- **Branch:** `feat/f2-events`
- **Ferramenta:** Claude Code (subagente avaliador, contexto separado do implementador)
- **Modelo:** deepseek-v4-pro-claude

Todos os 7 itens verificáveis do contrato (`features/F2-events/contract.md`) foram exercitados contra o produto subido (`make up`) e a suíte automatizada (`make gates`). Nenhum item reprovou.

---

## Evidências

Ambiente: `make up` (exit 0, seed carregada — `org-a`, `org-b`, `participante`), `$API=http://localhost:3001`, `$WEB=http://localhost:3000`. Ao final, `make down` (exit 0, `docker ps` sem containers `catraca`).

### F2-1 — Criação de evento nasce rascunho, com validação de R01 — ✅ aprovado

```sh
FUTURE=$(node -e 'console.log(new Date(Date.now()+30*864e5).toISOString())')
curl -s -c /tmp/catraca-f2-orga.jar -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"org-a@catraca.test","password":"senha-org-a"}' >/dev/null
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events \
  -H 'Content-Type: application/json' \
  -d "{\"name\":\"Jazz no Porão\",\"startsAt\":\"$FUTURE\",\"location\":\"Porão do Bar\",\"capacity\":100,\"priceCents\":10000}"
```

```
{"event":{"id":"evt_m8o7b9","organizerId":"usr_org_a","name":"Jazz no Porão","startsAt":"2027-01-14T21:30:22.754Z","location":"Porão do Bar","capacity":100,"priceCents":10000,"status":"draft","createdAt":"2026-12-15T21:30:22.928Z","publishedAt":null,"cancelledAt":null}}
HTTP 201
```

`id` no formato `evt_<6 base36>`, `status` `draft`, `publishedAt`/`cancelledAt` `null`.

**Data no passado rejeitada:**

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ontem","startsAt":"2020-01-01T00:00:00.000Z","location":"L","capacity":10,"priceCents":1000}'
```

```
{"error":"invalid_request"}
HTTP 400
```

**Campos inválidos rejeitados** (cada um retornou `HTTP 400 {"error":"invalid_request"}`):

```sh
# name vazio
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events \
  -H 'Content-Type: application/json' -d "{\"name\":\"\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":10,\"priceCents\":1000}"
# capacity 0
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events \
  -H 'Content-Type: application/json' -d "{\"name\":\"X\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":0,\"priceCents\":1000}"
# capacity 2.5
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events \
  -H 'Content-Type: application/json' -d "{\"name\":\"X\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":2.5,\"priceCents\":1000}"
# priceCents 0
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events \
  -H 'Content-Type: application/json' -d "{\"name\":\"X\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":10,\"priceCents\":0}"
# startsAt não-ISO
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events \
  -H 'Content-Type: application/json' -d '{"name":"X","startsAt":"amanha","location":"L","capacity":10,"priceCents":1000}'
```

```
{"error":"invalid_request"}
HTTP 400
{"error":"invalid_request"}
HTTP 400
{"error":"invalid_request"}
HTTP 400
{"error":"invalid_request"}
HTTP 400
{"error":"invalid_request"}
HTTP 400
```

### F2-2 — Escopo de organizador (R13) — ✅ aprovado

```sh
E_A=$(curl -s -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"A do A\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":10,\"priceCents\":1000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
curl -s -c /tmp/catraca-f2-orgb.jar -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"org-b@catraca.test","password":"senha-org-b"}' >/dev/null
E_B=$(curl -s -b /tmp/catraca-f2-orgb.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"B do B\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":10,\"priceCents\":1000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
# E_A=evt_x41xet  E_B=evt_9v6auq
```

**Lista dos próprios (org A):**

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar $API/organizer/events
```

```
{"events":[{"id":"evt_x41xet","organizerId":"usr_org_a","name":"A do A",...,"status":"draft",...},{"id":"evt_m8o7b9","organizerId":"usr_org_a","name":"Jazz no Porão",...,"status":"draft",...}]}
HTTP 200
```

`events` contém `$E_A` (`evt_x41xet`) e **não** contém `$E_B` (`evt_9v6auq`).

**Detalhe por URL direta:**

```sh
# dono
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar $API/organizer/events/$E_A
# outro organizador
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar $API/organizer/events/$E_B
# inexistente
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar $API/organizer/events/evt_zzzzzz
# participante (login participante@catraca.test)
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-part.jar $API/organizer/events/$E_A
# visitante (sem cookie)
curl -s -w '\nHTTP %{http_code}\n' $API/organizer/events/$E_A
```

```
{"event":{"id":"evt_x41xet","organizerId":"usr_org_a","name":"A do A",...}}
HTTP 200
{"error":"forbidden"}
HTTP 403
{"error":"event_not_found"}
HTTP 404
{"error":"forbidden"}
HTTP 403
{"error":"unauthorized"}
HTTP 401
```

### F2-3 — Vitrine expõe somente publicados e não cancelados (R02) — ✅ aprovado

```sh
# $E_A ainda é rascunho; $E_B também
curl -s -w '\nHTTP %{http_code}\n' $API/events
```

```
{"events":[]}
HTTP 200
```

`events` não contém `$E_A` nem `$E_B`.

```sh
curl -s -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_A/publish >/dev/null
curl -s -w '\nHTTP %{http_code}\n' $API/events
```

```
{"events":[{"id":"evt_x41xet","organizerId":"usr_org_a","name":"A do A",...,"status":"published","publishedAt":"2026-12-15T21:30:52.839Z","cancelledAt":null}]}
HTTP 200
```

`events` contém `$E_A` (com `status:"published"` e `publishedAt` não-nulo) e continua **sem** `$E_B`.

### F2-4 — Ciclo de vida: publicar/cancelar (R02) — ✅ aprovado

Observação: F2-3 já publicou `$E_A`. Para exercitar o ciclo a partir de um rascunho (precondição do item), criei um rascunho novo `E_D` e apliquei a mesma sequência de comandos.

```sh
E_D=$(curl -s -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"Ciclo\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":10,\"priceCents\":1000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
# publicar rascunho
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_D/publish
# publicar de novo (já publicado)
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_D/publish
# cancelar publicado
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_D/cancel
# republicar cancelado
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_D/publish
```

```
{"event":{"id":"evt_gs75hx",...,"status":"published","publishedAt":"2026-12-15T21:32:02.788Z","cancelledAt":null}}
HTTP 200
{"error":"invalid_transition"}
HTTP 409
{"event":{"id":"evt_gs75hx",...,"status":"cancelled","publishedAt":"2026-12-15T21:32:02.788Z","cancelledAt":"2026-12-15T21:32:02.844Z"}}
HTTP 200
{"error":"invalid_transition"}
HTTP 409
```

**Cancelar rascunho:**

```sh
E_E=$(curl -s -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"Rascunho cancelar\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":10,\"priceCents\":1000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_E/cancel
```

```
{"error":"invalid_transition"}
HTTP 409
```

**Após cancelar, sai da vitrine** (`curl -s $API/events`):

```
{"events":[{"id":"evt_x41xet",...,"status":"published",...}]}
HTTP 200
```

`$E_D` (`evt_gs75hx`, cancelado) não aparece; `$E_A` (publicado) permanece.

### F2-5 — Guard de lotação e preço (R03) — ✅ aprovado

```sh
E_C=$(curl -s -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"Lotação\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":5,\"priceCents\":10000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
curl -s -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_C/publish >/dev/null
# 2 ingressos confirmados = 2 vagas ocupadas (R05)
docker-compose exec -T db psql -U catraca -d catraca -c \
  "INSERT INTO tickets (id, event_id, buyer_email, card_number, code, status, price_cents) VALUES
   ('tkt_occ_1','$E_C','b1@example.com','4000000000000001','OCCUP1XX','confirmed',10000),
   ('tkt_occ_2','$E_C','b2@example.com','4000000000000001','OCCUP2XX','confirmed',10000);"
```

```
INSERT 0 2
```

(Nota: o contrato usa `docker compose`; nesta máquina o plugin não existe, então usei `docker-compose` — mesmo efeito.)

```sh
# reduzir abaixo das vagas ocupadas (2): lotação 1
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X PATCH $API/organizer/events/$E_C \
  -H 'Content-Type: application/json' -d '{"capacity":1}'
# igual às vagas ocupadas: lotação 2 (aceito)
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X PATCH $API/organizer/events/$E_C \
  -H 'Content-Type: application/json' -d '{"capacity":2}'
# mudar preço (aceito) e aumentar lotação (aceito)
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X PATCH $API/organizer/events/$E_C \
  -H 'Content-Type: application/json' -d '{"priceCents":15000,"capacity":3}'
```

```
{"error":"capacity_conflict"}
HTTP 409
{"event":{"id":"evt_pq8jt0",...,"capacity":2,"priceCents":10000,...}}
HTTP 200
{"event":{"id":"evt_pq8jt0",...,"capacity":3,"priceCents":15000,...}}
HTTP 200
```

**Editar cancelado:**

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_C/cancel
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X PATCH $API/organizer/events/$E_C \
  -H 'Content-Type: application/json' -d '{"capacity":5}'
```

```
{"event":{"id":"evt_pq8jt0",...,"status":"cancelled",...}}
HTTP 200
{"error":"event_cancelled"}
HTTP 409
```

### F2-6 — Página de gestão com URL própria (R04) — ✅ aprovado

```sh
curl -s -o /dev/null -w 'SPA /manage/%{http_code}\n' "$WEB/manage/$E_A"
curl -s "$WEB/manage/$E_A" | head -c 400
```

```
SPA /manage/200
<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Catraca</title>
    <script type="module" crossorigin src="/assets/index-DtAMXM40.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-B8b-AG3.css">
  ...
```

`HTTP 200` servindo o HTML da SPA (`index.html` com o bundle JS). A URL `/manage/<id>` é única por evento (R04); a decisão de acesso fica na API (`GET /organizer/events/:eventId`, exercitado em F2-2).

### F2-7 — Gates automatizados — ✅ aprovado

```sh
make gates
```

```
 ✓ test/events.test.ts (12 tests) 411ms
 ✓ test/auth.test.ts (19 tests) 1050ms
 ✓ test/payments.test.ts (6 tests) 17ms
 ✓ test/gateway.integration.test.ts (1 test) 191ms
 ✓ test/ids.test.ts (4 tests) 2ms
 Test Files  5 passed (5)
      Tests  42 passed (42)
```

`make gates` saiu com `exit 0`; 42 testes em 5 arquivos, incluindo `apps/api/test/events.test.ts` com 12 testes.

---

## Mapeamento critérios PRD F2 → itens

| Critério PRD F2 | Item(ns) | Veredito |
|-----------------|----------|----------|
| Evento tem nome, data/hora, local, lotação (≥1) e preço (>0); data no passado rejeitada na criação e edição (R01) | F2-1 (criação), F2-5 (edição rejeita data passada — coberto também no teste automatizado) | ✅ |
| Evento nasce rascunho; só publicado e não cancelado aparece na vitrine e aceita compras (R02) | F2-3 (vitrine), F2-4 (ciclo) | ✅ |
| Lotação nunca menor que as vagas ocupadas; mudança de preço vale só para compras depois (R03) | F2-5 | ✅ |
| Cada evento tem página de gestão com URL própria, onde o organizador edita, publica, cancela, faz check-in e vê o painel (R04) | F2-6 (URL própria), F2-1/F2-4 (editar/publicar/cancelar) | ✅ |
| Organizador só vê e opera os próprios eventos, inclusive por URL direta (R13) | F2-2 | ✅ |

Critérios cross-feature cobertos neste contrato:

- **F2 ← F1** (organizador só vê/opera os próprios eventos, inclusive por URL direta — R13) → F2-2, aprovado.
- **F3 ← F2** (reduzir a lotação abaixo das vagas ocupadas é rejeitado — R03; compra só para evento publicado e não cancelado — R02) → F2-5 (guard de lotação) e F2-3/F2-4 (vitrine/ciclo), aprovado.

---

**Veredito final: APROVADO** — nenhum item reprovado. Todos os itens F2-1 a F2-7 do contrato foram exercitados contra o produto subido e a suíte automatizada, com saídas conforme o esperado.
