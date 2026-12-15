# F3 — Ingressos e Compras — Contrato

> Acordo entre implementador e avaliador. O avaliador exercita os itens abaixo contra o produto subido (`make up`) e os testes automatizados (`make gates`), e registra o veredito com evidência em `features/F3-tickets/reports/*.md` (nunca editado pós-commit).

## 1. Pré-requisitos de ambiente

1. Docker (Compose) e Node.js 20 LTS disponíveis.
2. Repositório no branch `feat/f3-tickets` (ou `main` após integração), com o harness da raiz.
3. `make up` sobe db/api/web/gateway, aplica migrations e carrega a seed. Endereços: `$WEB=http://localhost:3000`, `$API=http://localhost:3001`, gateway em `3002` (modo `normal`).
4. Credenciais da seed (README): organizador A `org-a@catraca.test` / `senha-org-a`; participante `participante@catraca.test` / `senha-participante`.
5. Itens automatizados: `make gates` roda a suíte vitest em ambiente isolado (banco `catraca_test`, gateway `fast`).

Convenção de sessão no `curl`: `-c /tmp/catraca-f3-<papel>.jar -b /tmp/catraca-f3-<papel>.jar`. Data futura: `FUTURE=$(node -e 'console.log(new Date(Date.now()+30*864e5).toISOString())')`.

## 2. Itens verificáveis

### F3-1 — Gates automatizados (R05–R09, incl. concorrência R07)

```sh
make gates
```

Esperado: `exit 0`. A suíte `apps/api/test/tickets.test.ts` cobre, no mínimo:

- compra nasce `pending` e ocupa vaga (R06);
- cartão fora de 16 dígitos rejeita **antes** de criar ingresso (nenhuma linha em `tickets`);
- compra só para evento publicado e não cancelado (R02): rascunho e cancelado → `EventNotAvailableError`;
- decisão aprovada → `confirmed`; recusada → `declined` e vaga liberada (R08);
- `pending → confirmed/declined` só acontece a partir de `pending` (guarda R11);
- código único e "Meus ingressos" isolado por participante (R09);
- **rajada de concorrência**: 30 compras simultâneas em evento de lotação 5 → exatamente 5 sucesso e 25 `SoldOutError`, com `countOccupiedSeats === 5` (nunca > lotação — R07).

### F3-2 — Compra na vitrine nasce pendente e confirma com `0001` (R05, R06, R08)

```sh
# org A: cria e publica E (lotação 2, R$ 100,00)
curl -s -c /tmp/catraca-f3-orga.jar -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"org-a@catraca.test","password":"senha-org-a"}' >/dev/null
E=$(curl -s -b /tmp/catraca-f3-orga.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"Jazz no Porão\",\"startsAt\":\"$FUTURE\",\"location\":\"Porão do Bar\",\"capacity\":2,\"priceCents\":10000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
curl -s -b /tmp/catraca-f3-orga.jar -X POST $API/organizer/events/$E/publish >/dev/null

# participante compra com cartão 0001
curl -s -c /tmp/catraca-f3-part.jar -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"participante@catraca.test","password":"senha-participante"}' >/dev/null
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f3-part.jar -X POST $API/purchases \
  -H 'Content-Type: application/json' \
  -d "{\"eventId\":\"$E\",\"cardNumber\":\"4000000000000001\"}"
```

Esperado: `HTTP 202` e corpo `{"ticket":{"id":"tkt_...","eventId":"$E","code":"<8 chars>","status":"pending","priceCents":10000,"checkedIn":false,"createdAt":"...","event":{"id":"$E","name":"Jazz no Porão",...}}}`. A vitrine passa a mostrar `availableSeats: 1` (`curl -s $API/events`).

**Confirmação em até 5 s:**

```sh
sleep 6
curl -s -b /tmp/catraca-f3-part.jar $API/me/tickets
```

Esperado: o ingresso aparece com `status:"confirmed"` (recarregar basta — R08). O código `code` é único e fixo entre as duas leituras.

### F3-3 — Recusa libera a vaga (R05, R08)

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f3-part.jar -X POST $API/purchases \
  -H 'Content-Type: application/json' \
  -d "{\"eventId\":\"$E\",\"cardNumber\":\"4000000000000004\"}"
# resposta imediata 202 pending (ocupa a 2ª vaga); vitrine: availableSeats 0
sleep 40   # final 0004 recusa entre 30–40 s
curl -s $API/events          # availableSeats volta a 1
curl -s -b /tmp/catraca-f3-part.jar $API/me/tickets   # o ingresso de 0004 está declined
```

Esperado: `202` com `pending`; logo depois a vitrine mostra `availableSeats: 0`; passados 40 s, `availableSeats: 1` e o ingresso de `0004` em `status:"declined"` (vaga liberada — R08).

### F3-4 — Sem vaga → `sold_out` e "Ingressos esgotados" (R07)

```sh
# preenche as 2 vagas (0001 confirma rápido)
curl -s -b /tmp/catraca-f3-part.jar -X POST $API/purchases -H 'Content-Type: application/json' \
  -d "{\"eventId\":\"$E\",\"cardNumber\":\"4000000000000001\"}" >/dev/null
curl -s -b /tmp/catraca-f3-part.jar -X POST $API/purchases -H 'Content-Type: application/json' \
  -d "{\"eventId\":\"$E\",\"cardNumber\":\"4000000000000001\"}" >/dev/null
sleep 6   # confirmadas
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f3-part.jar -X POST $API/purchases \
  -H 'Content-Type: application/json' \
  -d "{\"eventId\":\"$E\",\"cardNumber\":\"4000000000000001\"}"
```

Esperado: `HTTP 409` e corpo `{"error":"sold_out"}`. A vitrine (`curl -s $API/events`) mostra `availableSeats: 0`, e em `$WEB` o evento exibe **"Ingressos esgotados"** no lugar do formulário de compra (R07).

### F3-5 — Concorrência: 30 compras simultâneas → 5×202 / 25×409 (R07)

```sh
# evento novo, lotação 5
E5=$(curl -s -b /tmp/catraca-f3-orga.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"Rajada\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":5,\"priceCents\":1000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
curl -s -b /tmp/catraca-f3-orga.jar -X POST $API/organizer/events/$E5/publish >/dev/null

seq 30 | xargs -P 30 -I{} curl -s -o /dev/null -w "%{http_code}\n" \
  -b /tmp/catraca-f3-part.jar -X POST $API/purchases \
  -H 'Content-Type: application/json' \
  -d "{\"eventId\":\"$E5\",\"cardNumber\":\"4000000000000001\"}" | sort | uniq -c
```

Esperado: exatamente **`5 202`** e **`25 409`** (as vagas ocupadas nunca passam de 5 — R07). Repetir com um evento novo (`E6`) e obter o mesmo resultado. O item F3-1 reproduz a mesma rajada no gates.

### F3-6 — "Meus ingressos" e isolamento por participante (R09, F3←F1)

```sh
curl -s -b /tmp/catraca-f3-part.jar $API/me/tickets
```

Esperado: `HTTP 200` e `tickets` contendo os ingressos comprados acima, cada um com `event` (nome/data), `status` e `code`. Sem cookie → `HTTP 401`.

**Isolamento:** criar outro participante (ou usar a conta `participante@catraca.test` vs. uma conta nova), logar e consultar `GET /me/tickets` → a lista **não** contém os ingressos do primeiro participante. Nenhum participante vê ingresso de outro.

### F3-7 — Compra só para publicado/não cancelado; guard de lotação (R02, R03; F3←F2)

```sh
# rascunho
D=$(curl -s -b /tmp/catraca-f3-orga.jar -X POST $API/organizer/events -H 'Content-Type: application/json' \
  -d "{\"name\":\"Rascunho\",\"startsAt\":\"$FUTURE\",\"location\":\"L\",\"capacity\":2,\"priceCents\":1000}" \
  | node -e 'process.stdin.on("data",d=>console.log(JSON.parse(d).event.id))')
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f3-part.jar -X POST $API/purchases \
  -H 'Content-Type: application/json' -d "{\"eventId\":\"$D\",\"cardNumber\":\"4000000000000001\"}"
# → 404 {"error":"event_not_available"}

# publicado e depois cancelado
curl -s -b /tmp/catraca-f3-orga.jar -X POST $API/organizer/events/$D/publish >/dev/null
curl -s -b /tmp/catraca-f3-orga.jar -X POST $API/organizer/events/$D/cancel >/dev/null
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f3-part.jar -X POST $API/purchases \
  -H 'Content-Type: application/json' -d "{\"eventId\":\"$D\",\"cardNumber\":\"4000000000000001\"}"
# → 404 {"error":"event_not_available"}
```

Esperado: rascunho → `404 {"error":"event_not_available"}`; cancelado → idem (R02).

**Guard de lotação (R03):** com o evento `$E` lotado (2 ocupadas, item F3-4), reduzir a lotação para 1 como organizador A → `409 {"error":"capacity_conflict"}` (F2 consome a contagem de ocupadas de R05). Aumentar é aceito.

### F3-8 — Cartão inválido rejeitado antes de criar o ingresso (R09/brief do gateway)

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f3-part.jar -X POST $API/purchases \
  -H 'Content-Type: application/json' -d "{\"eventId\":\"$E\",\"cardNumber\":\"123\"}"
```

Esperado: `HTTP 400 {"error":"invalid_request"}` e **nenhum** ingresso criado (as vagas ocupadas de `$E` não mudam). Códigos gerados em compras diferentes são todos distintos (coluna `code` `UNIQUE` + `newTicketCode()`).

## 3. Mapeamento critérios PRD F3 → itens

| Critério PRD F3 | Item(ns) |
|-----------------|----------|
| Vagas ocupadas = pendentes + confirmados; disponíveis = lotação − ocupadas; em cancelado, zero (R05) | F3-2 (availableSeats cai na compra), F3-3 (recusa libera), F3-4 (zero), F3-1 |
| Cada compra é de um ingresso; nasce pendente, já ocupa vaga e é respondida sem esperar o gateway (R06) | F3-2 |
| Sem vaga → recusada ("Ingressos esgotados" / `sold_out`); ocupadas nunca passam da lotação, nem simultâneas (R07) | F3-4, F3-5, F3-1 |
| Gateway aprova → `confirmed`; recusa → `declined` e vaga liberada (R08) | F3-2, F3-3, F3-1 |
| Código único; "Meus ingressos" mostra evento, status e código (R09) | F3-6, F3-8, F3-2 (código fixo) |

Critérios cross-feature cobertos neste contrato:

- **F3 ← F1** (compra vinculada ao participante autenticado; um participante não vê ingresso de outro — R09) → F3-6.
- **F3 ← F2** (reduzir lotação abaixo das ocupadas é rejeitado — R03; compra só para publicado e não cancelado — R02) → F3-7.
- **F3 ← F4** (decisão do gateway muda o status dentro do atraso da regra; recusa libera a vaga — R08) → F3-2 (confirma em ≤5 s), F3-3 (recusa em 30–40 s libera), F3-1.

## 4. O que é de F3 vs. o que F5/F7 finalizam

- **F3 garante aqui:** criação do ingresso, ocupação/liberação de vaga, código único, "Meus ingressos", aplicação de `confirmed`/`declined` via seam de F4, e a garantia de R07 sob concorrência (na capacidade `purchaseTicket`, compartilhada pelos dois canais).
- **F5 finaliza:** as rotas `/api/partner/*` que chamam `purchaseTicket` e mapeiam `EventNotAvailableError`/`SoldOutError`/`InvalidCardNumberError` para `404 event_not_available`/`409 sold_out`/`422 invalid_request`.
- **F7 finaliza:** no applier, revalidar o estado do evento/ingresso para ignorar a resposta tardia do gateway após cancelamento (R11) e transicionar `confirmed→refunded`/`pending→cancelled`. O `WHERE status='pending'` de F3 já impede o callback de sobrescrever um ingresso que saiu de `pending`.
