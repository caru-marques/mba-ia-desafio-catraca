# F6 — Check-in — Contrato

> Acordo entre implementador e avaliador. O avaliador exercita os itens abaixo contra o produto subido (`make up`) e os testes automatizados (`make gates`), e registra o veredito com evidência em `features/F6-checkin/reports/*.md` (nunca editado pós-commit).

## 1. Pré-requisitos de ambiente

1. Docker (Compose) e Node.js LTS disponíveis.
2. Repositório no branch `feat/f6-checkin` (ou `main` após integração), com o harness da raiz.
3. `make up` sobe db/api/web/gateway. Endereços: `$WEB=http://localhost:3000`, `$API=http://localhost:3001`.
4. Credenciais da seed: organizador A `org-a@catraca.test` / `senha-org-a`; participante `participante@catraca.test` / `senha-participante`.
5. Itens automatizados: `make gates` (banco `catraca_test`).

Convenção: `FUTURE=$(node -e 'console.log(new Date(Date.now()+30*864e5).toISOString())')`.

## 2. Itens verificáveis

### F6-1 — Gates automatizados

```sh
make gates
```

Esperado: `exit 0`. A suíte `apps/api/test/checkin.test.ts` cobre as 5 mensagens de R10 (código inválido/outro evento; evento cancelado; não confirmado; já utilizado; entrada liberada) e que só "Entrada liberada" marca `checked_in = true`.

### F6-2 — A ordem exata de R10 (efeito observável)

Pré: organizador A cria e publica `E` (lotação 5). Prepara ingressos com status conhecidos:

- `C1` = ingresso `confirmed` de `E`, não utilizado (compra via vitrine com `0001` ou inserção direta).
- `C2` = ingresso `pending` de `E` (compra com `0004` antes de recusar, ou inserção direta).
- Código de outro evento `C3` (ingresso de um segundo evento publicado).
- `ZZZZZZZZ` = código inexistente.

Para cada código, como organizador A:

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f6-orga.jar -X POST $API/organizer/events/$E/check-in \
  -H 'Content-Type: application/json' -d '{"code":"<CODIGO>"}'
```

Esperado, na ordem (e repetindo `C1` duas vezes):

| Entrada | Mensagem |
|---------|----------|
| `ZZZZZZZZ` | `Ingresso inválido para este evento` |
| `C3` (outro evento) | `Ingresso inválido para este evento` |
| `C1` | `Entrada liberada` |
| `C1` (de novo) | `Ingresso já utilizado` |
| `C2` (pending) | `Ingresso não confirmado` |

Todas respondem `HTTP 200` com `{"message":"..."}` exato.

### F6-3 — Evento cancelado → "Evento cancelado" (F6←F2)

```sh
# cancela E (publicado) e tenta o check-in de C1
curl -s -b /tmp/catraca-f6-orga.jar -X POST $API/organizer/events/$E/cancel >/dev/null
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f6-orga.jar -X POST $API/organizer/events/$E/check-in \
  -H 'Content-Type: application/json' -d '{"code":"<C1>"}'
```

Esperado: `HTTP 200` com `{"message":"Evento cancelado"}`. E um código inválido em evento cancelado responde `{"message":"Ingresso inválido para este evento"}` (o passo 1 de R10 vem antes do 2).

### F6-4 — Check-in não é status: flag `checkedIn` (F6←F3)

```sh
curl -s -H "X-Api-Key: catraca_partner_key_dev_123456" "$API/api/partner/tickets/<ticketId de C1>"
```

Esperado: antes do check-in, `checkedIn:false`; depois de "Entrada liberada", `checkedIn:true` **com `status` inalterado** (`confirmed`). O `status` não vira um status de "usado".

### F6-5 — Escopo de organizador (R13)

```sh
# organizador B tenta check-in no evento de A
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f6-orgb.jar -X POST $API/organizer/events/$E/check-in \
  -H 'Content-Type: application/json' -d '{"code":"<C1>"}'
# participante tenta
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f6-part.jar -X POST $API/organizer/events/$E/check-in \
  -H 'Content-Type: application/json' -d '{"code":"<C1>"}'
# sem login
curl -s -o /dev/null -w '%{http_code}\n' -X POST $API/organizer/events/$E/check-in \
  -H 'Content-Type: application/json' -d '{"code":"<C1>"}'
```

Esperado: `403` (outro organizador), `403` (participante), `401` (visitante).

## 3. Mapeamento critérios PRD F6 → itens

| Critério PRD F6 | Item(ns) |
|-----------------|----------|
| A mensagem segue a ordem exata de R10 | F6-2 (as 5 na ordem), F6-3 (cancelado), F6-1 |
| Em evento cancelado, "Evento cancelado" pode aparecer no lugar do campo | F6-3 |
| O check-in não é um status: é o flag `checkedIn`, à parte do status | F6-4 |

Critérios cross-feature cobertos neste contrato:

- **F6 ← F2** (usa o ciclo de vida do evento: cancelado → "Evento cancelado") → F6-3.
- **F6 ← F3** (reflete o status e o flag `checkedIn` do ingresso) → F6-2 (não confirmado), F6-4 (flag).

## 4. O que é de F6 vs. o que F8 finaliza

- **F6 garante aqui:** a ordem de R10, a escrita do flag `checked_in`, e a superfície HTTP de check-in.
- **F8 finaliza:** contar os check-ins no painel (R12), lendo `checked_in` dos ingressos `confirmed`.
