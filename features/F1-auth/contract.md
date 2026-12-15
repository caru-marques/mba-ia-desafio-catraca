# F1 — Contas e Acesso — Contrato

> Acordo entre implementador e avaliador. O avaliador exercita os itens abaixo contra o produto subido e os testes automatizados. Nada aqui cobre vitrine/telas (F2).

## Pré-requisitos de ambiente

1. Docker (Compose) e Node.js 20 LTS disponíveis.
2. Repositório clonado e ambiente subido com `make up` (sobe db/api/web/gateway, aplica migrations e carrega a seed). A API fica em **`$API=http://localhost:3001`**.
3. Credenciais da seed (README): organizador A `org-a@catraca.test` / `senha-org-a`; organizador B `org-b@catraca.test` / `senha-org-b`; participante `participante@catraca.test` / `senha-participante`.
4. Itens automatizados: `make gates` roda a suíte vitest em ambiente isolado (banco `catraca_test`).

Convenção para sessão no `curl`: usar `-c /tmp/catraca-jar.txt -b /tmp/catraca-jar.txt` para que o `Set-Cookie` de login/logout mantenha o cookie jar atualizado.

## Itens verificáveis

### V1 — Rota pública sem sessão (visitante vê a vitrine)
```sh
curl -s -o /dev/null -w '%{http_code}' $API/health
```
Esperado: `200` (sem cookie). A vitrine em si é entregue por F2; a contribuição de F1 é **não** impor autenticação global — rotas públicas nunca exigem sessão.

### V2 — Participante cria a própria conta
```sh
curl -s -X POST $API/auth/signup -H 'Content-Type: application/json' \
  -d '{"name":"Ana","email":"ana@example.com","password":"senha123"}'
```
Esperado: HTTP `201` e corpo `{"user":{"id":"usr_...","email":"ana@example.com","name":"Ana","role":"participant"}}`.

### V3 — E-mail duplicado rejeitado
Repetir o comando de V2.
Esperado: HTTP `409` e corpo `{"error":"email_in_use"}`.

### V4 — Corpo inválido rejeitado
```sh
curl -s -X POST $API/auth/signup -H 'Content-Type: application/json' \
  -d '{"name":"X","email":"nao-email","password":"123"}'
```
Esperado: HTTP `400` e corpo `{"error":"invalid_request"}`.

### V5 — Organizador não se cadastra pelo produto
```sh
curl -s -X POST $API/auth/signup -H 'Content-Type: application/json' \
  -d '{"name":"Zed","email":"zed@example.com","password":"senha123","role":"organizer"}'
```
Esperado: HTTP `400` e corpo `{"error":"invalid_request"}`. Não existe rota HTTP que crie organizador (contas de organizador vêm da seed).

### V6 — Participante entra (login) e recebe sessão
```sh
curl -s -i -c /tmp/catraca-jar.txt -X POST $API/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ana@example.com","password":"senha123"}'
```
Esperado: HTTP `200`, corpo `{"user":{... "email":"ana@example.com" ... "role":"participant"}}` e cabeçalho `Set-Cookie: catraca_session=...` (HttpOnly).

### V7 — Senha incorreta rejeitada
```sh
curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"ana@example.com","password":"errada!"}'
```
Esperado: HTTP `401` e corpo `{"error":"invalid_credentials"}`.

### V8 — Conta de organizador vem da seed e faz login
```sh
curl -s -X POST $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"org-a@catraca.test","password":"senha-org-a"}'
```
Esperado: HTTP `200` e corpo `{"user":{... "role":"organizer"}}`.

### V9 — Sessão atual (me)
```sh
curl -s -b /tmp/catraca-jar.txt $API/auth/me            # após o login de V6
curl -s -o /dev/null -w '%{http_code}' $API/auth/me     # sem cookie
```
Esperado: com cookie → HTTP `200` `{"user":{...}}`; sem cookie → HTTP `401` `{"error":"unauthorized"}`.

### V10 — Participante sai (logout)
```sh
curl -s -i -c /tmp/catraca-jar.txt -b /tmp/catraca-jar.txt -X POST $API/auth/logout
curl -s -o /dev/null -w '%{http_code}' -b /tmp/catraca-jar.txt $API/auth/me
```
Esperado: logout → HTTP `204` e `Set-Cookie` que limpa `catraca_session`; depois → HTTP `401`.

### V11 — Área de organizador restrita (R13)
```sh
# jar do organizador A
curl -s -c /tmp/catraca-org-jar.txt -X POST $API/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"org-a@catraca.test","password":"senha-org-a"}' >/dev/null
# jar do participante (login de V6, se ainda válido)
curl -s -o /dev/null -w 'visitante=%{http_code}\n' $API/organizer/area
curl -s -o /dev/null -w 'participante=%{http_code}\n' -b /tmp/catraca-jar.txt $API/organizer/area
curl -s -b /tmp/catraca-org-jar.txt $API/organizer/area
```
Esperado: visitante → `401`; participante → `403` (`{"error":"forbidden"}`); organizador → `200` `{"user":{... "role":"organizer"}}`.

### V12 — Organizador só acessa os próprios eventos (R13)
Coberto pelos testes automatizados (`make gates`): a suíte `apps/api/test/auth.test.ts` insere eventos do org A e do org B e afirma, em `GET /organizer/events/:eventId`:

- organizador dono → `200`;
- evento de outro organizador → `403`;
- evento inexistente → `404`;
- participante → `403`.

Checagem manual opcional (eventos inseridos via SQL na seed):
```sh
docker compose exec -T db psql -U catraca -d catraca -c \
  "INSERT INTO events (id, organizer_id, name, starts_at, location, capacity, price_cents, status) VALUES
   ('evt_a','usr_org_a','Evento A', now() + interval '1 day','Local A',10,10000,'published'),
   ('evt_b','usr_org_b','Evento B', now() + interval '1 day','Local B',10,10000,'published');"
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-org-jar.txt $API/organizer/events/evt_a   # 200
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-org-jar.txt $API/organizer/events/evt_b   # 403
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-org-jar.txt $API/organizer/events/evt_zz  # 404
```

## Mapeamento critérios PRD F1 → itens

| Critério PRD F1 | Item(ns) |
|-----------------|----------|
| Visitante, sem login, vê a vitrine de eventos | V1 |
| Participante cria a própria conta (nome, e-mail e senha), entra e sai | V2, V3, V4, V6, V7, V9, V10 |
| Organizador não se cadastra pelo produto; as contas vêm da seed | V5, V8 |
| Participante e visitante não acessam a área de organizador (R13) | V11 |
| `authorization` escopa cada organizador aos próprios eventos (R13) | V12 |

Critério cross-feature coberto neste contrato: **F2 ← F1** — organizador autenticado só vê e opera os próprios eventos, inclusive por URL direta (R13) → V12.
