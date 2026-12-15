# Relatório de avaliação — F6 (Check-in)

**Veredito geral: APROVADO**

- **Data:** 2026-12-15
- **Commit avaliado:** `d241794380c3baca799bb0ca4f6bf1767ef11893` (HEAD, `main` integrada)
- **Commit da feature:** `f9cb188` (F6: implementa check-in)
- **Branch:** `main` (integrada)
- **Ferramenta:** Claude Code (subagente avaliador, contexto separado do implementador)
- **Modelo:** deepseek-v4-pro-claude

Todos os 5 itens verificáveis do contrato (`features/F6-checkin/contract.md`) foram exercitados contra o produto subido (live stack já em execução — não rodei `make up`/`down`/`gates`, pois os avaliadores irmãos F5/F8 compartilham o mesmo Compose). O orquestrador já executou `make gates` (exit 0, 64 testes, incluindo `checkin.test.ts`); verifiquei a cobertura automatizada lendo `apps/api/test/checkin.test.ts`. Nenhum item reprovou.

---

## Evidências

Ambiente: live stack em execução — `$API=http://localhost:3001`, `$WEB=http://localhost:3000`. `FUTURE=$(node -e 'console.log(new Date(Date.now()+30*864e5).toISOString())')` = `2027-01-14T23:03:26.016Z`. Sessões em cookie jars distintos em `/tmp`: `catraca-f6-orga.jar`, `catraca-f6-orgb.jar`, `catraca-f6-part.jar`. Evento `E1=evt_s9bqit` criado/publicado (lotação 5), evento `E2=evt_0m7zuc` criado/publicado (para o "código de outro evento"), evento `E3=evt_kwdstf` criado/publicado/cancelado (para F6-3).

### F6-1 — Gates automatizados — ✅ aprovado

Cobertura verificada por leitura de `apps/api/test/checkin.test.ts` (não re-executado, conforme coordenação; o orquestrador relatou `make gates` com `exit 0`, 64 testes). O arquivo cobre, no escopo de F6:

- as 5 mensagens de R10 na ordem exata (`it('responde as 5 mensagens de R10 na ordem correta')`);
- evento cancelado: código válido → `"Evento cancelado"` e código inválido → `"Ingresso inválido para este evento"` (`it('em evento cancelado…')`);
- só "Entrada liberada" marca `checked_in = true` (status inalterado `confirmed`) (`it('check-in não muda o status; só marca checked_in')`);
- escopo de organizador 403/403/401 (`it('escopo de organizador…')`);
- corpo sem `code` → `400 {"error":"invalid_request"}` (`it('corpo sem code responde 400')`).

### F6-2 — A ordem exata de R10 — ✅ aprovado

Pré: `E1=evt_s9bqit` (publicado, lotação 5). Ingressos preparados:
- `C1` = `LTVYPSWQ` (`tkt_yatv6o`, `confirmed`, comprado via parceiro com `0001` e confirmado);
- `C2` = `PND00001` (`tkt_f6_c2`, `pending`, inserção direta);
- `C3` = `OTH00001` (`tkt_f6_c3`, `confirmed` de `E2=evt_0m7zuc`, outro evento);
- `ZZZZZZZZ` = código inexistente.

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f6-orga.jar -X POST $API/organizer/events/evt_s9bqit/check-in \
  -H 'Content-Type: application/json' -d '{"code":"<CODIGO>"}'
```

```
=== 1. unknown code ZZZZZZZZ ===
{"message":"Ingresso inválido para este evento"}
HTTP 200
=== 2. code of another event OTH00001 ===
{"message":"Ingresso inválido para este evento"}
HTTP 200
=== 3. confirmed unused C1 LTVYPSWQ ===
{"message":"Entrada liberada"}
HTTP 200
=== 4. same code again LTVYPSWQ ===
{"message":"Ingresso já utilizado"}
HTTP 200
=== 5. pending code PND00001 ===
{"message":"Ingresso não confirmado"}
HTTP 200
```

As 5 mensagens saem na ordem exata de R10, todas `HTTP 200` com `{"message":"..."}` exato.

### F6-3 — Evento cancelado → "Evento cancelado" (F6←F2) — ✅ aprovado

`E3=evt_kwdstf` criado/publicado, com ingresso `confirmed` `CAN00001` (`tkt_f6_e3`), depois cancelado:

```sh
curl -s -b /tmp/catraca-f6-orga.jar -X POST $API/organizer/events/evt_kwdstf/cancel   # HTTP 200
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f6-orga.jar -X POST $API/organizer/events/evt_kwdstf/check-in \
  -H 'Content-Type: application/json' -d '{"code":"CAN00001"}'
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-f6-orga.jar -X POST $API/organizer/events/evt_kwdstf/check-in \
  -H 'Content-Type: application/json' -d '{"code":"ZZZZZZZZ"}'
```

```
=== valid code on cancelled event ===
{"message":"Evento cancelado"}
HTTP 200
=== invalid code on cancelled event ===
{"message":"Ingresso inválido para este evento"}
HTTP 200
```

Código válido em evento cancelado → `"Evento cancelado"`; código inválido em evento cancelado → `"Ingresso inválido para este evento"` (o passo 1 de R10 vem antes do passo 2, como manda a regra).

### F6-4 — Check-in não é status: flag `checkedIn` (F6←F3) — ✅ aprovado

Ingresso `confirmed` `C1b=JBLF58TV` (`tkt_i4ri7g`) comprado via parceiro. Consulta antes e depois do check-in:

```sh
curl -s -w '\nHTTP %{http_code}\n' -H 'X-Api-Key: catraca_partner_key_dev_123456' "$API/api/partner/tickets/tkt_i4ri7g"
```

```
=== before check-in ===
{"ticketId":"tkt_i4ri7g","code":"JBLF58TV","eventId":"evt_s9bqit","status":"confirmed","checkedIn":false}
HTTP 200
=== after check-in ("Entrada liberada") ===
{"ticketId":"tkt_i4ri7g","code":"JBLF58TV","eventId":"evt_s9bqit","status":"confirmed","checkedIn":true}
HTTP 200
```

Antes do check-in `checkedIn:false`; depois de "Entrada liberada" `checkedIn:true` **com `status` inalterado** (`confirmed`). O `status` não vira um status de "usado" — check-in é flag, não status.

### F6-5 — Escopo de organizador (R13) — ✅ aprovado

Usando `E1=evt_s9bqit` (dono: organizador A) e código `LTVYPSWQ`:

```sh
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f6-orgb.jar -X POST $API/organizer/events/evt_s9bqit/check-in -H 'Content-Type: application/json' -d '{"code":"LTVYPSWQ"}'
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f6-part.jar -X POST $API/organizer/events/evt_s9bqit/check-in -H 'Content-Type: application/json' -d '{"code":"LTVYPSWQ"}'
curl -s -o /dev/null -w '%{http_code}\n' -X POST $API/organizer/events/evt_s9bqit/check-in -H 'Content-Type: application/json' -d '{"code":"LTVYPSWQ"}'
```

```
=== org B tries check-in on org A's event ===
403
=== participant tries check-in ===
403
=== no login ===
401
```

Outro organizador → `403`, participante → `403`, visitante (sem login) → `401`, conforme esperado.

---

## Mapeamento contrato → veredito

| Item do contrato | Veredito |
|------------------|----------|
| F6-1 — Gates automatizados (cobertura de R10 + flag `checked_in`) | ✅ |
| F6-2 — Ordem exata de R10 (5 mensagens, `HTTP 200`) | ✅ |
| F6-3 — Evento cancelado → "Evento cancelado"; inválido → "Ingresso inválido" | ✅ |
| F6-4 — Check-in é flag `checkedIn`, não status (`status` permanece `confirmed`) | ✅ |
| F6-5 — Escopo de organizador (403/403/401) | ✅ |

Critérios cross-feature cobertos neste contrato:

- **F6 ← F2** (ciclo de vida do evento: cancelado → "Evento cancelado") → F6-3, aprovado.
- **F6 ← F3** (status e flag `checkedIn` do ingresso) → F6-2 ("Ingresso não confirmado"), F6-4 (flag), aprovado.

---

**Veredito final: APROVADO** — nenhum item reprovado. Todos os itens F6-1 a F6-5 do contrato foram exercitados contra o produto subido (evidências próprias via `curl`) e a suíte automatizada (verificada por leitura de `apps/api/test/checkin.test.ts`), com saídas conforme o esperado.
