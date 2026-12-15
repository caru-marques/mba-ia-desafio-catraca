# F1 — Contas e Acesso — Spec

> Decisões técnicas da feature. Contexto: PRD §5, brief `specific.md` ("Quem usa" e R13), plano `PLANO.md` Fase 3 (Wave 1).

## Escopo

F1 provê **`identity`** (sessão + conta de participante) e **`authorization`** (escopo de organizador). Não consome nenhuma feature.

- Conta de participante: criar (signup), entrar (login), sair (logout) e ler a sessão atual (me).
- Conta de organizador: vem da seed; **não** há cadastro de organizador pelo produto.
- Autorização: guarda de papel `organizer` e escopo de cada organizador aos próprios eventos (R13).

## Decisões

### Sessão
- JWT assinado (HS256) com payload `{ sub, email, role }` (tipo `TokenPayload`, já existente em `lib/auth.ts`), expiração de 7 dias.
- Transporte em cookie HTTP-only `catraca_session` (constante já existente `COOKIE_NAME`), com `path=/`, `SameSite=Lax`, `secure=false` (HTTP local).
- Logout é **client-side**: limpa o cookie no navegador (`Set-Cookie` com expiração). O token não é revogado no servidor — a sessão termina quando o cliente descarta o cookie. Com `curl -c/-b` (cookie jar), o `Set-Cookie` do logout atualiza o jar e o token deixa de ser enviado.

### Identity
- `POST /auth/signup` cria **sempre** `role='participant'`. Enviar `role` diferente de `participant` é rejeitado com 400.
- E-mail normalizado (`trim` + `lowercase`) e único: checagem prévia (409) + constraint `UNIQUE` do banco.
- Senha com hash bcrypt (cost 10), mínimo de 6 caracteres.
- IDs de usuário gerados por `newUserId()` → `usr_<10 chars base36>` (adicionado em `lib/ids.ts`).

### Authorization
- Middleware `authenticate`: lê o cookie de sessão, valida o JWT e popula `request.user`.
- Guard `requireOrganizer`: 401 sem usuário; 403 se `role !== 'organizer'`.
- `requireEventOwner`: carrega o evento por `:eventId`; 404 se não existe; 403 se `organizer_id !== user.sub`; caso contrário popula `request.event`. É o primitivo que F2 consome para restringir cada organizador aos próprios eventos.
- **Não há hook global de autenticação**: a autenticação é opt-in por rota (`preHandler`). Rotas públicas (saúde e, na F2, a vitrine) não são bloqueadas.

### Rotas

| Método | Rota | Auth | Respostas |
|--------|------|------|-----------|
| POST | `/auth/signup` | — | 201 `{user}` · 400 `{"error":"invalid_request"}` · 409 `{"error":"email_in_use"}` |
| POST | `/auth/login` | — | 200 `{user}` + cookie · 400 `invalid_request` · 401 `{"error":"invalid_credentials"}` |
| POST | `/auth/logout` | — | 204 (limpa cookie) |
| GET | `/auth/me` | `authenticate` | 200 `{user}` · 401 `{"error":"unauthorized"}` |
| GET | `/organizer/area` | `authenticate` + `requireOrganizer` | 200 `{user}` · 401 · 403 `{"error":"forbidden"}` |
| GET | `/organizer/events/:eventId` | + `requireEventOwner` | 200 `{event:{id,name,status}}` · 404 · 403 |

`{user}` = `{ id, email, name, role }`. O papel `organizer` só existe via seed.

### Arquivos

- `apps/api/src/lib/auth.ts` — **mantido** (hash/verify, `signToken`/`verifyToken`, `TokenPayload`, `Role`, `COOKIE_NAME`).
- `apps/api/src/lib/ids.ts` — **adicionado** `newUserId()`.
- `apps/api/src/lib/users.ts` — **novo**: consultas (`findUserByEmail`, `findUserById`) e serialização (`toPublicUser`).
- `apps/api/src/middleware/auth.ts` — **novo**: `authenticate`, `requireOrganizer`, `requireEventOwner` + augment de tipos em `request.user`/`request.event`.
- `apps/api/src/routes/auth.ts` — **novo**: rotas acima.
- `apps/api/src/app.ts` — **alterado**: registra `authRoutes`.
- Testes: `apps/api/test/auth.test.ts`.

## Fora de escopo (desta feature)

- Vitrine de eventos e demais telas (F2 e seguintes).
- Cadastro de organizador pelo produto (nunca existirá).
- Revogação de token no servidor (sessão é stateless via cookie).
