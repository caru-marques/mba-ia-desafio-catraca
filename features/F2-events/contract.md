# F2 — Eventos — Contrato

> Acordo entre implementador e avaliador. O avaliador exercita os itens abaixo contra o produto subido (`make up`) e os testes automatizados (`make gates`), e registra o veredito com evidência em `features/F2-events/reports/*.md` (nunca editado pós-commit).

## 1. Pré-requisitos de ambiente

1. Docker (Compose) e Node.js 20 LTS disponíveis.
2. Repositório no branch `feat/f2-events` (ou `main` após integração), com o harness da raiz.
3. `make up` sobe db/api/web/gateway, aplica migrations e carrega a seed. Endereços: `$WEB=http://localhost:3000`, `$API=http://localhost:3001`.
4. Credenciais da seed (README): organizador A `org-a@catraca.test` / `senha-org-a`; organizador B `org-b@catraca.test` / `senha-org-b`; participante `participante@catraca.test` / `senha-participante`.
5. Itens automatizados: `make gates` roda a suíte vitest em ambiente isolado (banco `catraca_test`).

Convenção de sessão no `curl`: usar `-c /tmp/catraca-f2-orga.jar -b /tmp/catraca-f2-orga.jar` (e análogos para org B e participante). Data futura: `$(node -e 'console.log(new Date(Date.now()+30*864e5).toISOString())')`.

## 2. Itens verificáveis

### F2-1 — Criação de evento nasce rascunho, com validação de R01

```sh
FUTURE=$(node -e 'console.log(new Date(Date.now()+30*864e5).toISOString())')

# login org A
curl -s -c /tmp/catraca-f2-orga.jar -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"org-a@catraca.test","password":"senha-org-a"}' >/dev/null

curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events \
  -H 'Content-Type: application/json' \
  -d "{\"name\":\"Jazz no Porão\",\"startsAt\":\"$FUTURE\",\"location\":\"Porão do Bar\",\"capacity\":100,\"priceCents\":10000}"
```

Esperado: `HTTP 201` e corpo `{"event":{"id":"evt_...","organizerId":"usr_org_a","name":"Jazz no Porão","startsAt":"...","location":"Porão do Bar","capacity":100,"priceCents":10000,"status":"draft","createdAt":"...","publishedAt":null,"cancelledAt":null}}` — `id` no formato `evt_<6 base36>`, `status` sempre `draft`, `publishedAt`/`cancelledAt` `null`.

**Data no passado rejeitada:**

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ontem","startsAt":"2020-01-01T00:00:00.000Z","location":"L","capacity":10,"priceCents":1000}'
```

Esperado: `HTTP 400` e corpo `{"error":"invalid_request"}`.

**Campos inválidos rejeitados** (cada um → `HTTP 400 {"error":"invalid_request"}`): `name` vazio, `capacity: 0`, `capacity: 2.5`, `priceCents: 0`, `startsAt` não-ISO.

### F2-2 — Escopo de organizador (R13)

```sh
# cria evento do org A e guarda o id
E_A=$(curl -s -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"A do A\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":10,\"priceCents\":1000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')

# login org B e cria evento do org B
curl -s -c /tmp/catraca-f2-orgb.jar -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"org-b@catraca.test","password":"senha-org-b"}' >/dev/null
E_B=$(curl -s -b /tmp/catraca-f2-orgb.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"B do B\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":10,\"priceCents\":1000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
```

**Lista dos próprios:** `curl -s -b /tmp/catraca-f2-orga.jar $API/organizer/events` → `HTTP 200`, `events` contém `$E_A` e **não** contém `$E_B`.

**Detalhe por URL direta:**
- dono: `curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f2-orga.jar $API/organizer/events/$E_A` → `200`.
- outro organizador: `... -b /tmp/catraca-f2-orga.jar $API/organizer/events/$E_B` → `403` `{"error":"forbidden"}`.
- inexistente: `... $API/organizer/events/evt_zzzzzz` → `404` `{"error":"event_not_found"}`.
- participante (login `participante@catraca.test`): `... $API/organizer/events/$E_A` → `403`.
- visitante (sem cookie): `curl -s -o /dev/null -w '%{http_code}\n' $API/organizer/events/$E_A` → `401`.

### F2-3 — Vitrine expõe somente publicados e não cancelados (R02)

```sh
# $E_A ainda é rascunho; $E_B também
curl -s $API/events
```

Esperado: `HTTP 200` e `events` **não** contém `$E_A` nem `$E_B`.

```sh
curl -s -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_A/publish >/dev/null
curl -s $API/events
```

Esperado: `events` **contém** `$E_A` (com `status:"published"` e `publishedAt` não-nulo) e continua **sem** `$E_B`.

### F2-4 — Ciclo de vida: publicar/cancelar (R02)

```sh
# publicar rascunho
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_A/publish
# publicar de novo (já publicado)
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_A/publish
# cancelar publicado
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_A/cancel
# republicar cancelado
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_A/publish
```

Esperado, na ordem: `200` (`status:"published"`), `409 {"error":"invalid_transition"}`, `200` (`status:"cancelled"`, `cancelledAt` não-nulo), `409 {"error":"invalid_transition"}`.

Cancelar rascunho também responde `409 {"error":"invalid_transition"}`. Após cancelar, `$E_A` **sai** da vitrine (`curl -s $API/events`).

### F2-5 — Guard de lotação e preço (R03)

```sh
# evento publicado com lotação 5
E_C=$(curl -s -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"Lotação\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":5,\"priceCents\":10000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
curl -s -b /tmp/catraca-f2-orga.jar -X POST $API/organizer/events/$E_C/publish >/dev/null

# 2 ingressos confirmados = 2 vagas ocupadas (R05)
docker compose exec -T db psql -U catraca -d catraca -c \
  "INSERT INTO tickets (id, event_id, buyer_email, card_number, code, status, price_cents) VALUES
   ('tkt_occ_1','$E_C','b1@example.com','4000000000000001','OCCUP1XX','confirmed',10000),
   ('tkt_occ_2','$E_C','b2@example.com','4000000000000001','OCCUP2XX','confirmed',10000);"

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

Esperado, na ordem: `409 {"error":"capacity_conflict"}`, `200` (`capacity:2`), `200` (`priceCents:15000`, `capacity:3`).

**Editar cancelado:** após cancelar `$E_C`, `PATCH` → `409 {"error":"event_cancelled"}`.

### F2-6 — Página de gestão com URL própria (R04)

```sh
curl -s -o /dev/null -w 'SPA /manage/%{http_code}\n' "$WEB/manage/$E_A"
```

Esperado: `HTTP 200` servindo o HTML da SPA (`index.html` com o bundle JS). O navegador em `$WEB/manage/$E_A` renderiza a página de gestão daquele evento (nome, data, lotação, preço, status e as ações publicar/cancelar quando cabíveis). A URL é única por evento (R04); o que decide o acesso é a API (`GET /organizer/events/:eventId` — item F2-2), de modo que abrir a URL de um evento de outro organizador não exibe dados dele (R13).

### F2-7 — Gates automatizados

```sh
make gates
```

Esperado: `exit 0`; a suíte `apps/api/test/events.test.ts` (12 testes) e as demais passam (total 42 testes, 5 arquivos).

## 3. Mapeamento critérios PRD F2 → itens

| Critério PRD F2 | Item(ns) |
|-----------------|----------|
| Evento tem nome, data/hora, local, lotação (≥1) e preço (>0); data no passado rejeitada na criação e edição (R01) | F2-1 (criação), F2-5 (edição rejeita data passada — coberto também no teste automatizado) |
| Evento nasce rascunho; só publicado e não cancelado aparece na vitrine e aceita compras (R02) | F2-3 (vitrine), F2-4 (ciclo) |
| Lotação nunca menor que as vagas ocupadas; mudança de preço vale só para compras depois (R03) | F2-5 |
| Cada evento tem página de gestão com URL própria, onde o organizador edita, publica, cancela, faz check-in e vê o painel (R04) | F2-6 (URL própria), F2-1/F2-4 (editar/publicar/cancelar) |
| Organizador só vê e opera os próprios eventos, inclusive por URL direta (R13) | F2-2 |

Critérios cross-feature cobertos neste contrato:

- **F2 ← F1** (organizador só vê/opera os próprios eventos, inclusive por URL direta — R13) → F2-2.
- **F3 ← F2** (reduzir a lotação abaixo das vagas ocupadas é rejeitado — R03; compra só para evento publicado e não cancelado — R02) → F2-5 (guard de lotação) e F2-3/F2-4 (vitrine/ciclo). A imposição "compra só para publicado" no fluxo de compra é de F3; F2 entrega o estado e o guard que F3 consome.
