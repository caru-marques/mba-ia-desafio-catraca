# F5 — API de Parceiros — Spec

> Decisões técnicas da feature. Contexto: PRD §5 (F5) e §8 (cross-feature F5←F2/F3), brief `specific.md` (contrato fixo da API de parceiros), `PLANO.md` Fase 6 (Wave 4, paralela com F6/F8).
> Regra de ouro: **quem implementa não avalia** — este arquivo é do implementador; a avaliação é feita por agente separado.

## 1. Escopo

F5 provê **`partner-api`**: o contrato fixo HTTP com o qual o avaliador conversa pela linha de comando. Consome **`events`** (F2) e **`tickets`** (F3).

- Três rotas sob `/api/partner/*`, todas exigindo o cabeçalho `X-Api-Key`.
- `GET /api/partner/events` — eventos publicados e não cancelados, com `availableSeats` (R02/R05).
- `POST /api/partner/events/{eventId}/purchases` — compra de um ingresso, `202` com `pending` (R06/R07).
- `GET /api/partner/tickets/{ticketId}` — consulta de ingresso de qualquer canal, com `status` e `checkedIn`.

F5 **não cria modelo novo**: reusa a capacidade `tickets` de F3 (`purchaseTicket`, `findTicketById`, `listPublishedEventsWithAvailability`) e o modelo de `events` de F2. O que F5 adiciona é a superfície HTTP (rotas, autenticação por chave, mapeamento de erros e formato de resposta) sobre o que já existe.

## 2. Fronteira F5 × demais features

| Responsabilidade | Dono |
|------------------|------|
| Modelo `events` + ciclo de vida (R02) | F2 |
| Modelo `tickets` + `purchaseTicket` + ocupação de vaga (R05/R07) | F3 |
| Rotas `/api/partner/*`, chave `X-Api-Key`, mapeamento de erros | **F5** |
| Decisão do gateway (`pending → confirmed/declined`) | F4/F3 |
| Check-in (R10) e painel (R12) | F6 / F8 |

## 3. Decisões

### 3.1 Autenticação por chave

- A chave de parceiro vem de `config.partnerApiKey` (`process.env.PARTNER_API_KEY || 'catraca_partner_key_dev_123456'`). Já configurada no `docker-compose.yml` e no `docker-compose.test.yml`.
- Guard `requirePartnerKey` lido do cabeçalho `X-Api-Key` (Fastify normaliza para `x-api-key`). Sem o cabeçalho ou com chave diferente → `401 {"error":"unauthorized"}`. O guard é `preHandler` das **três** rotas.
- A comparação é exata (`===`). A chave é documentada no README.

### 3.2 Rotas e contrato fixo

| Método | Rota | Sucesso | Erros |
|--------|------|---------|-------|
| GET | `/api/partner/events` | `200 [ {...} ]` | `401 unauthorized` |
| POST | `/api/partner/events/:eventId/purchases` | `202 {ticketId,code,status}` | `401` · `422 invalid_request` · `404 event_not_available` · `409 sold_out` |
| GET | `/api/partner/tickets/:ticketId` | `200 {ticketId,code,eventId,status,checkedIn}` | `401` · `404 ticket_not_found` |

- `GET /api/partner/events` devolve um **array** (não `{events:[...]}`) com itens `{ id, name, startsAt, priceCents, availableSeats }` — exatamente o contrato fixo do brief. `availableSeats` vem de `listPublishedEventsWithAvailability` (R05: lotação − pendentes − confirmados; evento publicado sempre tem `availableSeats ≥ 0`).
- `POST .../purchases` corpo `{ buyerEmail, cardNumber }`. A ordem de verificação é a do brief: **chave → corpo → evento → vaga**.
  1. Corpo inválido (campo faltando, `buyerEmail` mal formado, `cardNumber` sem 16 dígitos) → `422 {"error":"invalid_request"}`.
  2. `purchaseTicket` rejeita evento inexistente/rascunho/cancelado → `404 {"error":"event_not_available"}` (R02).
  3. `purchaseTicket` rejeita sem vaga → `409 {"error":"sold_out"}` (R07).
  - Sucesso: `202 { ticketId, code, status:"pending" }`. A compra é disparada no gateway (`chargeTicket`) como na vitrine — a decisão chega depois via callback (R06/R08).
- `GET /api/partner/tickets/:ticketId` devolve `{ ticketId, code, eventId, status, checkedIn }`; ingresso inexistente → `404 {"error":"ticket_not_found"}`. Consulta qualquer canal (vitrine ou API), pois lê a tabela `tickets` sem filtrar por `participant_id`.

### 3.3 Compra sem vínculo a conta

- A compra pela API chama `purchaseTicket({ eventId, buyerEmail, cardNumber, participantId: null })` — `participant_id` fica `NULL`, então o ingresso **não** aparece em "Meus ingressos" de ninguém, mas ocupa vaga e conta para lotação, painel, check-in e cancelamento exatamente como as da vitrine (R06/R12).

### 3.4 Arquivos

- `apps/api/src/routes/partner.ts` — **novo**: as três rotas + guard `requirePartnerKey`.
- `apps/api/src/app.ts` — **alterado**: registra `partnerRoutes`.
- `apps/api/test/partner.test.ts` — **novo**: testes de integração do contrato F5.
- Frontend: nenhuma mudança (a API de parceiros é consumida por sistemas externos, não pela SPA).

## 4. Fora de escopo (desta feature)

- Rotas da vitrine (`/events`, `/purchases`) e "Meus ingressos" (F2/F3).
- Decisão assíncrona do gateway (F4/F3) — F5 só dispara `chargeTicket` e devolve `pending`.
- Check-in (F6) e painel (F8).
- Cancelamento e transições de ingresso (F7).
- Mais de um ingresso por compra e qualquer outro item do "fora de escopo" do produto.
