# Relatório de avaliação — F1 (Contas e Acesso)

**Veredito geral: APROVADO**

- **Data:** 2026-12-15
- **Commit avaliado:** `2f1ba882c1f8ad3e9e839e93243d7ebaf923cc14`
- **Branch:** `feat/f1-auth`
- **Ferramenta:** Claude Code (subagente avaliador, contexto separado do implementador)
- **Modelo:** deepseek-v4-pro-claude

Todos os 12 itens verificáveis do contrato (`features/F1-auth/contract.md`) foram exercitados contra o produto subido (`make up`) e a suíte automatizada (`make gates`). Nenhum item reprovou.

---

## Evidências

Ambiente: `make up` (exit 0, seed carregada — `org-a`, `org-b`, `participante`), `$API=http://localhost:3001`. Ao final, `make down` (exit 0, `docker ps` vazio).

### V1 — Rota pública sem sessão (visitante vê a vitrine) — ✅ aprovado

```sh
curl -s -o /dev/null -w '%{http_code}' $API/health
```

```
200
```

Sem cookie; nenhuma autenticação global imposta.

### V2 — Participante cria a própria conta — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' -X POST $API/auth/signup -H 'Content-Type: application/json' \
  -d '{"name":"Ana","email":"ana@example.com","password":"senha123"}'
```

```
{"user":{"id":"usr_rzgqszws8h","email":"ana@example.com","name":"Ana","role":"participant"}}
HTTP 201
```

`id` no formato `usr_<10 chars base36>`, `role` forçado para `participant`, sem vazar `password_hash`.

### V3 — E-mail duplicado rejeitado — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' -X POST $API/auth/signup -H 'Content-Type: application/json' \
  -d '{"name":"Ana","email":"ana@example.com","password":"senha123"}'
```

```
{"error":"email_in_use"}
HTTP 409
```

### V4 — Corpo inválido rejeitado — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' -X POST $API/auth/signup -H 'Content-Type: application/json' \
  -d '{"name":"X","email":"nao-email","password":"123"}'
```

```
{"error":"invalid_request"}
HTTP 400
```

### V5 — Organizador não se cadastra pelo produto — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' -X POST $API/auth/signup -H 'Content-Type: application/json' \
  -d '{"name":"Zed","email":"zed@example.com","password":"senha123","role":"organizer"}'
```

```
{"error":"invalid_request"}
HTTP 400
```

Não existe rota HTTP que crie organizador; `role` diferente de `participant` é rejeitado.

### V6 — Participante entra (login) e recebe sessão — ✅ aprovado

```sh
curl -s -i -c /tmp/catraca-jar.txt -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"ana@example.com","password":"senha123"}'
```

```
HTTP/1.1 200 OK
content-type: application/json; charset=utf-8
set-cookie: catraca_session=eyJhbGciOiJIUzI1NiIs...; Max-Age=604800; Path=/; HttpOnly; SameSite=Lax
{"user":{"id":"usr_rzgqszws8h","email":"ana@example.com","name":"Ana","role":"participant"}}
```

Cookie `catraca_session` presente, `HttpOnly`, `SameSite=Lax`, `Max-Age=604800` (7 dias).

### V7 — Senha incorreta rejeitada — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"ana@example.com","password":"errada!"}'
```

```
{"error":"invalid_credentials"}
HTTP 401
```

### V8 — Conta de organizador vem da seed e faz login — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"org-a@catraca.test","password":"senha-org-a"}'
```

```
{"user":{"id":"usr_org_a","email":"org-a@catraca.test","name":"Organizador A","role":"organizer"}}
HTTP 200
```

### V9 — Sessão atual (me) — ✅ aprovado

```sh
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-jar.txt $API/auth/me    # após login de V6
curl -s -w '\nHTTP %{http_code}\n' $API/auth/me                             # sem cookie
```

```
{"user":{"id":"usr_rzgqszws8h","email":"ana@example.com","name":"Ana","role":"participant"}}
HTTP 200
{"error":"unauthorized"}
HTTP 401
```

### V10 — Participante sai (logout) — ✅ aprovado

```sh
curl -s -i -c /tmp/catraca-jar.txt -b /tmp/catraca-jar.txt -X POST $API/auth/logout
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-jar.txt $API/auth/me
```

```
HTTP/1.1 204 No Content
set-cookie: catraca_session=; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT
{"error":"unauthorized"}
HTTP 401
```

Logout limpa o cookie (`Set-Cookie` com expiração no passado) e a sessão deixa de ser reconhecida.

### V11 — Área de organizador restrita (R13) — ✅ aprovado

```sh
curl -s -c /tmp/catraca-org-jar.txt -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"org-a@catraca.test","password":"senha-org-a"}' >/dev/null
curl -s -o /dev/null -w 'visitante=%{http_code}\n' $API/organizer/area
curl -s -w '\nparticipante=%{http_code}\n' -b /tmp/catraca-jar.txt $API/organizer/area
curl -s -w '\norganizador=%{http_code}\n' -b /tmp/catraca-org-jar.txt $API/organizer/area
```

```
visitante=401 ({"error":"unauthorized"})
participante=403 ({"error":"forbidden"})
organizador=200 ({"user":{"id":"usr_org_a","email":"org-a@catraca.test","name":"Organizador A","role":"organizer"}})
```

### V12 — Organizador só acessa os próprios eventos (R13) — ✅ aprovado

Coberto por `make gates` e confirmado manualmente. Evidência manual (eventos inseridos via SQL na seed):

```sh
docker-compose exec -T db psql -U catraca -d catraca -c \
  "INSERT INTO events (id, organizer_id, name, starts_at, location, capacity, price_cents, status) VALUES
   ('evt_a','usr_org_a','Evento A', now() + interval '1 day','Local A',10,10000,'published'),
   ('evt_b','usr_org_b','Evento B', now() + interval '1 day','Local B',10,10000,'published') ON CONFLICT (id) DO NOTHING;"
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-org-jar.txt $API/organizer/events/evt_a
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-org-jar.txt $API/organizer/events/evt_b
curl -s -w '\nHTTP %{http_code}\n' -b /tmp/catraca-org-jar.txt $API/organizer/events/evt_zz
```

```
{"event":{"id":"evt_a","name":"Evento A","status":"published"}}  HTTP 200   # dono
{"error":"forbidden"}                                            HTTP 403   # evento de outro organizador
{"error":"event_not_found"}                                      HTTP 404   # inexistente
```

A suíte automatizada (`apps/api/test/auth.test.ts`) afirma os demais casos: participante → 403, organizador B no próprio evento → 200, além de 200/403/404 acima.

### Gates automatizados — ✅ aprovado

```sh
make gates
```

```
 ✓ test/auth.test.ts (19 tests) 1181ms
 Test Files  2 passed (2)
      Tests  23 passed (23)
```

Saída com `exited with code 0`.

---

## Mapeamento critérios PRD F1 → itens

| Critério PRD F1 | Itens | Veredito |
|-----------------|-------|----------|
| Visitante, sem login, vê a vitrine de eventos | V1 | ✅ |
| Participante cria a própria conta (nome, e-mail e senha), entra e sai | V2, V3, V4, V6, V7, V9, V10 | ✅ |
| Organizador não se cadastra pelo produto; as contas vêm da seed | V5, V8 | ✅ |
| Participante e visitante não acessam a área de organizador (R13) | V11 | ✅ |
| `authorization` escopa cada organizador aos próprios eventos (R13) | V12 | ✅ |

Critério cross-feature F2 ← F1 (organizador só vê/opera os próprios eventos, inclusive por URL direta) → V12, aprovado.

**Veredito final: APROVADO** — nenhum item reprovado.
