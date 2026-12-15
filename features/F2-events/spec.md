# F2 — Eventos — Spec

> Decisões técnicas da feature. Contexto: PRD §5 (F2), brief `specific.md` (R01–R04, R13), `PLANO.md` Fase 4 (Wave 2).
> Regra de ouro: **quem implementa não avalia** — este arquivo é do implementador; a avaliação é feita por agente separado.

## 1. Escopo

F2 provê **`events`**: o modelo de evento e o ciclo de vida **rascunho → publicado → cancelado**. Consome **`identity`** e **`authorization`** de F1.

- CRUD de eventos restrito ao organizador (criar, listar os próprios, ler, editar).
- Ciclo de vida: nascer rascunho (R02), publicar (rascunho → publicado), cancelar (publicado → cancelado).
- Validações de R01 (campos + data futura) e R03 (lotação nunca abaixo das vagas ocupadas).
- Vitrine pública (`GET /events`): somente eventos publicados e não cancelados (R02).
- Página de gestão com URL própria por evento (R04): `/manage/:eventId` no frontend.
- Escopo de organizador (R13): cada organizador só vê/opera os próprios eventos, inclusive por URL direta.

## 2. Fronteira F2 × demais features

| Responsabilidade | Dono |
|------------------|------|
| Modelo `events` + ciclo rascunho→publicado→cancelado | **F2** |
| Escopo de organizador (`requireEventOwner`) | F1 (primitivo) / F2 consome |
| Validação R01 (campos + data futura, criar e editar) | **F2** |
| Guard R03 (lotação ≥ vagas ocupadas) | **F2** (conta `pending`+`confirmed` na tabela `tickets`) |
| Preço vigente por compra (snapshot do preço no ingresso) | F3 (o ticket grava `price_cents` no momento da compra) |
| Transição de ingressos no cancelamento (R11) | F7 (F2 só muda o status do evento) |
| Vitrine exibir "Ingressos esgotados" e vagas disponíveis | F3/F5 |
| Check-in e painel na página de gestão | F6 / F8 |

## 3. Decisões

### 3.1 Modelo

- A tabela `events` já existe na migration `001_init.sql` e é **adotada como está** (colunas `id`, `organizer_id`, `name`, `starts_at`, `location`, `capacity`, `price_cents`, `status`, `created_at`, `published_at`, `cancelled_at`; constraints `capacity >= 1`, `price_cents > 0`, `status IN ('draft','published','cancelled')`).
- IDs: `newEventId()` → `evt_<6 chars base36>` (já em `lib/ids.ts`).
- O tipo `EventRow` e `findEventById` que estavam em `middleware/auth.ts` **migraram para `lib/events.ts`** (fonte única), mantendo o primitivo `requireEventOwner` de F1 sem mudança de comportamento.

### 3.2 Validação (R01)

- `name` e `location`: string não vazia (após `trim`).
- `startsAt`: string ISO válida e **no futuro** (`new Date(v).getTime() > Date.now()`), tanto na criação quanto na edição.
- `capacity`: inteiro `>= 1`.
- `priceCents`: inteiro `> 0` (preço em centavos, consistente com a API de parceiros de F5).
- Corpo inválido responde `400 {"error":"invalid_request"}`.

### 3.3 Ciclo de vida (R02)

- **Criar** sempre insere `status='draft'`.
- **Publicar** (`POST /organizer/events/:eventId/publish`): somente de `draft`; define `published_at`. Outro status → `409 {"error":"invalid_transition"}`.
- **Cancelar** (`POST /organizer/events/:eventId/cancel`): somente de `published`; define `cancelled_at`. Outro status → `409 {"error":"invalid_transition"}`.
- **Cancelado é terminal**: `publish` não republica (só parte de `draft`) e `update` rejeita com `409 {"error":"event_cancelled"}`. Isso prepara R11 (F7 completa as transições dos ingressos).

### 3.4 Guard de lotação (R03)

- Na edição, se `capacity` for informado e for **menor que as vagas ocupadas** (`pending` + `confirmed` em `tickets`, R05), responde `409 {"error":"capacity_conflict"}`.
- `countOccupiedSeats(eventId)` em `lib/events.ts` conta direto na tabela `tickets`. Com F2 sozinho (sem ingressos) o guard é trivialmente satisfeito; a regra fica completa quando F3 cria ingressos.
- **Preço**: edição de `priceCents` é permitida e persistida. O efeito "vale só para compras futuras" é garantido por F3 (o ticket guarda `price_cents` no momento da compra), não por F2.

### 3.5 Rotas

| Método | Rota | Auth | Respostas |
|--------|------|------|-----------|
| GET | `/events` | — (pública) | 200 `{events:[PublicEvent]}` (só `published`) |
| POST | `/organizer/events` | organizador | 201 `{event}` · 400 `invalid_request` |
| GET | `/organizer/events` | organizador | 200 `{events:[PublicEvent]}` (só os próprios) |
| GET | `/organizer/events/:eventId` | organizador + dono | 200 `{event}` · 404 `event_not_found` · 403 `forbidden` |
| PATCH | `/organizer/events/:eventId` | organizador + dono | 200 `{event}` · 400 · 409 `capacity_conflict`/`event_cancelled` |
| POST | `/organizer/events/:eventId/publish` | organizador + dono | 200 `{event}` · 409 `invalid_transition` |
| POST | `/organizer/events/:eventId/cancel` | organizador + dono | 200 `{event}` · 409 `invalid_transition` |

`PublicEvent` (JSON camelCase): `{ id, organizerId, name, startsAt, location, capacity, priceCents, status, createdAt, publishedAt, cancelledAt }` — `startsAt`/`createdAt` ISO UTC, `publishedAt`/`cancelledAt` ISO ou `null`.

A rota `GET /organizer/events/:eventId` que F1 deixou como stub (retornava `{id,name,status}`) foi **substituída** pela versão completa de F2. O teste de F1 segue passando (`toMatchObject` é subset).

### 3.6 Frontend (R04)

- SPA React + Vite, servido pelo nginx. Roteamento client-side próprio (sem dependência nova), com fallback `try_files` já no nginx para `/index.html`.
- Páginas:
  - `/` — vitrine (pública, consome `GET /events`).
  - `/login` — entrada de organizador (consome `POST /auth/login` de F1).
  - `/manage` — área do organizador: lista os próprios eventos + formulário de criação.
  - `/manage/:eventId` — **página de gestão** (R04): edita, publica e cancela. URL única por evento. Check-in e painel são placeholders (F6/F8).
- O nginx faz proxy das rotas da API para o serviço `api` (`/auth/`, `/organizer/`, `/events`, `/api/`), então o frontend chama a API no mesmo domínio — cookies HttpOnly fluem sem CORS.
- Autenticação: `GET /auth/me` popula a sessão; páginas de gestão redirecionam para `/login` se não houver organizador.

### 3.7 Arquivos

- `apps/api/src/lib/events.ts` — **novo**: tipos, `toPublicEvent`, `findEventById`, `listOrganizerEvents`, `listPublishedEvents`, `countOccupiedSeats`, `insertEvent`, `updateEventRow`, `publishEventRow`, `cancelEventRow`.
- `apps/api/src/middleware/auth.ts` — **alterado**: importa `EventRow`/`findEventById` de `lib/events` (remove a definição local; `requireEventOwner` inalterado).
- `apps/api/src/routes/events.ts` — **novo**: rotas acima + validação.
- `apps/api/src/routes/auth.ts` — **alterado**: remove o stub `GET /organizer/events/:eventId` (agora em F2).
- `apps/api/src/app.ts` — **alterado**: registra `eventRoutes`.
- `apps/api/vitest.config.ts` — **novo**: `fileParallelism: false` (as suítes compartilham o banco e fazem TRUNCATE; evita corrida entre arquivos).
- `apps/api/Dockerfile` — **alterado**: copia `vitest.config.ts` no target `test`.
- `apps/api/test/events.test.ts` — **novo**: testes de integração (contrato F2).
- Frontend: `apps/web/src/{api,format,router,session}.ts/tsx`, `StatusLabel.tsx`, `pages/{Storefront,Login,Organizer,EventManage}.tsx`, `App.tsx`, `index.css`, `nginx.conf`.

## 4. Fora de escopo (desta feature)

- Ingressos, compra, vagas disponíveis/"Ingressos esgotados" (F3).
- Transições de ingresso no cancelamento e "resposta tardia ignorada" (F7).
- Check-in (F6) e painel (F8) — apenas placeholders na página de gestão.
- API de parceiros (F5).
- Qualidade visual: nenhum critério avalia design.
