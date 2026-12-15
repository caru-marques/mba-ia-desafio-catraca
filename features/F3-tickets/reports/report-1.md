# Relatório de avaliação — F3 (Ingressos e Compras)

**Veredito geral: APROVADO**

- **Data:** 2026-12-15
- **Commit avaliado:** `f5f008bcfd86494482711c0bbc80321b4e221cef`
- **Branch:** `feat/f3-tickets`
- **Ferramenta:** Claude Code (subagente avaliador, contexto separado do implementador)
- **Modelo:** deepseek-v4-pro-claude

Todos os 8 itens verificáveis do contrato (`features/F3-tickets/contract.md`) foram exercitados contra o produto subido (`make up`) e a suíte automatizada (`make gates`). Nenhum item reprovou.

---

## Evidências

Ambiente: `make up` (exit 0, seed carregada — `org-a`, `org-b`, `participante`), `$API=http://localhost:3001`, `$WEB=http://localhost:3000`. Ao final, `make down` (exit 0, `docker ps` sem containers `catraca`). `FUTURE=$(node -e 'console.log(new Date(Date.now()+30*864e5).toISOString())')` = `2027-01-14T22:17:35.421Z`.

### F3-1 — Gates automatizados (R05–R09, incl. concorrência R07) — ✅ aprovado

```sh
make gates
```

```
 ✓ test/events.test.ts (12 tests) 417ms
 ✓ test/tickets.test.ts (7 tests) 499ms
 ✓ test/auth.test.ts (19 tests) 1057ms
 ✓ test/payments.test.ts (6 tests) 17ms
 ✓ test/gateway.integration.test.ts (1 test) 191ms
 ✓ test/ids.test.ts (4 tests) 2ms
 Test Files  6 passed (6)
      Tests  49 passed (49)
```

`make gates` saiu com `exit 0`; 49 testes em 6 arquivos, incluindo `apps/api/test/tickets.test.ts` com 7 testes cobrindo: compra nasce `pending` e ocupa vaga (R06); cartão fora de 16 dígitos rejeitado antes de criar ingresso; rascunho/cancelado → `EventNotAvailableError` (R02); decisão aprovada → `confirmed`, recusada → `declined` e vaga liberada (R08); guarda `pending → confirmed/declined` só a partir de `pending` (R11); código único e "Meus ingressos" isolado (R09); rajada de 30 compras simultâneas → 5×202/25×409 com `countOccupiedSeats === 5` (R07).

### F3-2 — Compra na vitrine nasce pendente e confirma com `0001` (R05, R06, R08) — ✅ aprovado

Evento `E=evt_s68595` criado e publicado (lotação 2, R$ 100,00). Compra com cartão `4000000000000001`:

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f3-part.jar -X POST $API/purchases \
  -H 'Content-Type: application/json' \
  -d "{\"eventId\":\"$E\",\"cardNumber\":\"4000000000000001\"}"
```

```
{"ticket":{"id":"tkt_5ohra5","eventId":"evt_s68595","code":"D2WGV5JA","status":"pending","priceCents":10000,"checkedIn":false,"createdAt":"2026-12-15T22:17:46.419Z","event":{"id":"evt_s68595","name":"Jazz no Porão","startsAt":"2027-01-14T22:17:35.421Z","location":"Porão do Bar"}}}
HTTP 202
```

`availableSeats` passou a `1` (`curl -s $API/events`). Após `sleep 6`, `GET /me/tickets` retorna o ingresso com `status:"confirmed"` e o mesmo `code` `D2WGV5JA` (único e fixo entre as duas leituras).

### F3-3 — Recusa libera a vaga (R05, R08) — ✅ aprovado

Compra com cartão `4000000000000004`:

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f3-part.jar -X POST $API/purchases \
  -H 'Content-Type: application/json' \
  -d "{\"eventId\":\"$E\",\"cardNumber\":\"4000000000000004\"}"
```

```
{"ticket":{"id":"tkt_hocjcf",...,"code":"DNDP9HA9","status":"pending",...}}
HTTP 202
```

Vitrine imediatamente após: `availableSeats=0` (ocupa a 2ª vaga). Após `sleep 40` (recusa do final `0004` entre 30–40 s): `availableSeats=1` e o ingresso `tkt_hocjcf` com `status:"declined"` — vaga liberada.

### F3-4 — Sem vaga → `sold_out` e "Ingressos esgotados" (R07) — ✅ aprovado

Com `E` em 1 vaga ocupada + 1 livre (após F3-3), preenchi a vaga restante com `0001` e tentei comprar de novo:

```
--- fill 1 (0001) ---
{"ticket":{"id":"tkt_p51rb9",...,"status":"pending",...}}
HTTP 202
--- fill 2 (0001) ---
{"error":"sold_out"}
HTTP 409
--- tentativa de compra com evento lotado (0001) ---
{"error":"sold_out"}
HTTP 409
```

Vitrine: `availableSeats=0`. O SPA é servido em `$WEB` (`HTTP 200`, `index.html` com bundle), e o bundle contém a string **"Ingressos esgotados"** (`grep -o 'Ingressos esgotados'` no `index-*.js` retornou a string). `GET $API/events` com `availableSeats: 0` dirige essa exibição no frontend.

### F3-5 — Concorrência: 30 compras simultâneas → 5×202 / 25×409 (R07) — ✅ aprovado

Eventos novos `E5=evt_cd1t89` e `E6=evt_x2xmbv` (lotação 5), publicados; rajada de 30 compras simultâneas com `0001`:

```sh
seq 30 | xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" \
  -b /tmp/catraca-f3-part.jar -X POST $API/purchases \
  -H 'Content-Type: application/json' \
  -d "{\"eventId\":\"$E5\",\"cardNumber\":\"4000000000000001\"}" | sort | uniq -c
```

```
   5 202
  25 409
```

Repetido com `E6`: mesmo resultado (`5 202` / `25 409`). Ocupação no banco (`SELECT event_id, count(*) ... GROUP BY event_id`) = `5` para `E5` e `5` para `E6` — nunca acima da lotação.

### F3-6 — "Meus ingressos" e isolamento por participante (R09, F3←F1) — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f3-part.jar $API/me/tickets
```

```
{"tickets":[{"id":"tkt_q36k8w","eventId":"evt_x2xmbv","code":"PA5FPL24","status":"confirmed","priceCents":1000,"checkedIn":false,"createdAt":"...","event":{"id":"evt_x2xmbv","name":"Rajada 2","startsAt":"...","location":"L"}}, ...]}  # 13 ingressos
HTTP 200
```

Cada ingresso traz `event` (nome/data/local), `status` e `code`. Sem cookie → `HTTP 401 {"error":"unauthorized"}`.

**Isolamento:** criei `extra-f3@catraca.test` via `POST /auth/signup` (201) e `POST /auth/login` (200). `GET /me/tickets` do novo participante → `{"tickets":[]}` (`HTTP 200`, lista vazia) — não contém nenhum ingresso do participante seed (13 ingressos).

### F3-7 — Compra só para publicado/não cancelado; guard de lotação (R02, R03; F3←F2) — ✅ aprovado

Rascunho `D=evt_e95srz`:

```
# compra em rascunho
{"error":"event_not_available"}
HTTP 404

# publicar + cancelar, comprar de novo
{"error":"event_not_available"}
HTTP 404
```

**Guard de lotação (R03):** com `E` lotado (2 `confirmed` + 1 `declined`; vagas ocupadas = 2), reduzir lotação para 1:

```
{"error":"capacity_conflict"}
HTTP 409
```

Aumentar para 3 → `HTTP 200` aceito (`capacity:3`).

### F3-8 — Cartão inválido rejeitado antes de criar o ingresso (R09/brief do gateway) — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f3-part.jar -X POST $API/purchases \
  -H 'Content-Type: application/json' -d "{\"eventId\":\"$E\",\"cardNumber\":\"123\"}"
```

```
{"error":"invalid_request"}
HTTP 400
```

Contagem de ingressos de `E` antes e depois = `3` (inalterada — nenhum ingresso criado). Unicidade de `code` em todo o banco: `13` ingressos, `13` códigos distintos (`SELECT count(*), count(DISTINCT code) FROM tickets`).

---

## Mapeamento critérios PRD F3 → itens

| Critério PRD F3 | Item(ns) | Veredito |
|-----------------|----------|----------|
| Vagas ocupadas = pendentes + confirmados; disponíveis = lotação − ocupadas; em cancelado, zero (R05) | F3-2 (availableSeats cai na compra), F3-3 (recusa libera), F3-4 (zero), F3-1 | ✅ |
| Cada compra é de um ingresso; nasce pendente, já ocupa vaga e é respondida sem esperar o gateway (R06) | F3-2 | ✅ |
| Sem vaga → recusada ("Ingressos esgotados" / `sold_out`); ocupadas nunca passam da lotação, nem simultâneas (R07) | F3-4, F3-5, F3-1 | ✅ |
| Gateway aprova → `confirmed`; recusa → `declined` e vaga liberada (R08) | F3-2, F3-3, F3-1 | ✅ |
| Código único; "Meus ingressos" mostra evento, status e código (R09) | F3-6, F3-8, F3-2 (código fixo) | ✅ |

Critérios cross-feature cobertos neste contrato:

- **F3 ← F1** (compra vinculada ao participante autenticado; um participante não vê ingresso de outro — R09) → F3-6, aprovado.
- **F3 ← F2** (reduzir lotação abaixo das ocupadas é rejeitado — R03; compra só para publicado e não cancelado — R02) → F3-7, aprovado.
- **F3 ← F4** (decisão do gateway muda o status dentro do atraso da regra; recusa libera a vaga — R08) → F3-2 (confirma em ≤5 s), F3-3 (recusa em 30–40 s libera), F3-1, aprovado.

---

**Veredito final: APROVADO** — nenhum item reprovado. Todos os itens F3-1 a F3-8 do contrato foram exercitados contra o produto subido e a suíte automatizada, com saídas conforme o esperado.
