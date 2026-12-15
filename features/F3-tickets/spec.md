# F3 — Ingressos e Compras — Spec

> Decisões técnicas da feature. Contexto: PRD §5 (F3) e §8 (cross-feature F3←F1/F2/F4), brief `specific.md` (R05–R09), `PLANO.md` Fase 5 (Wave 3).
> Regra de ouro: **quem implementa não avalia** — este arquivo é do implementador; a avaliação é feita por agente separado.

## 1. Escopo

F3 provê **`tickets`**: o modelo de ingresso, o ciclo de vida **`pending → confirmed/declined`**, o **código único** e a **ocupação de vaga** (R05). Consome **`events`** (F2), **`identity`** (F1) e **`payments`** (F4).

- Compra na vitrine, feita pelo participante autenticado — `POST /purchases`.
- "Meus ingressos" do participante — `GET /me/tickets`.
- Ocupação de vaga sob concorrência (R07): transação com `SELECT ... FOR UPDATE` + recontagem.
- Aplicação da decisão do gateway (`pending → confirmed/declined`) via o seam de F4 (R08).
- Snapshot do preço no momento da compra (R03/R12).
- Capacidade **`tickets`** reutilizável pela API de parceiros (F5) via `lib/tickets.ts`.

## 2. Fronteira F3 × demais features

| Responsabilidade | Dono |
|------------------|------|
| Modelo `tickets` + transição `pending → confirmed/declined` | **F3** |
| Código único por ingresso (R09) | **F3** |
| Ocupação de vaga (R05) e recusa sem vaga (R07) | **F3** |
| "Meus ingressos" + vínculo ao participante (R09) | **F3** |
| Vitrine exibir "Ingressos esgotados" e vagas disponíveis | **F3** (estende a vitrine de F2) |
| Compra pela API de parceiros (rotas `/api/partner/*`) | F5 (consome `purchaseTicket`) |
| Decisão do gateway (tabela do cartão + callback) | F4 |
| Transições `confirmed→refunded` e `pending→cancelled` no cancelamento (R11) | F7 |
| Check-in (R10) e painel (R12) | F6 / F8 |

## 3. Decisões

### 3.1 Modelo

- A tabela `tickets` já existe na migration `001_init.sql` e é **adotada como está**: `id`, `event_id` (FK), `participant_id` (nullable — compras da API não têm conta), `buyer_email`, `card_number`, `code` (`UNIQUE`), `status`, `price_cents`, `checked_in`, `created_at`, `updated_at`. **Não há migration nova.**
- IDs: `newTicketId()` → `tkt_<6 chars base36>` (já em `lib/ids.ts`). Código público: `newTicketCode()` → 8 chars (alfabeto sem caracteres ambíguos; já em `lib/ids.ts`).
- `TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded'` (constraint já existente).
- `price_cents` é o **snapshot do preço** do evento no momento da compra (R03/R12) — não muda quando o organizador altera o preço do evento depois.

### 3.2 Ocupação de vaga e concorrência (R05, R07)

`purchaseTicket({ eventId, buyerEmail, cardNumber, participantId? })`:

1. Valida o cartão (`isValidCardNumber`, 16 dígitos — helper de F4) **antes de qualquer I/O de banco**; inválido → `InvalidCardNumberError` e **nenhum ingresso é criado** (brief do gateway).
2. `BEGIN`.
3. `SELECT * FROM events WHERE id = $1 FOR UPDATE` — **bloqueia a linha do evento**, serializando compras simultâneas do mesmo evento.
4. Evento inexistente **ou** `status != 'published'` → `EventNotAvailableError` (R02: só publicado e não cancelado aceita compra).
5. `SELECT COUNT(*) FROM tickets WHERE event_id = $1 AND status IN ('pending','confirmed')` — vagas ocupadas **sob o lock** (R05).
6. Ocupadas `>= capacity` → `SoldOutError` (R07).
7. `INSERT` do ingresso com `status='pending'`, `price_cents` = preço atual do evento, `code = newTicketCode()`, `participant_id` conforme o canal.
8. `COMMIT`.

Fora da transação, `initiateCharge(ticketId, cardNumber)` (F4) dispara a cobrança. O gateway responde `202` **de imediato** (a decisão chega depois, via callback), então a rota responde **sem esperar a decisão** (R06).

O `FOR UPDATE` na linha do evento + a recontagem dentro da mesma transação garantem que as vagas ocupadas **nunca passam da lotação**, mesmo com compras simultâneas (R07). É provado por teste automatizado (30 compras simultâneas → 5 criadas + 25 `sold_out`) e pela rajada manual do contrato.

### 3.3 Aplicação da decisão do gateway (R08)

F3 registra, via `setGatewayDecisionApplier` (seam de F4), um aplicador que escreve no banco:

```sql
UPDATE tickets SET status = $1, updated_at = now()
 WHERE id = $2 AND status = 'pending'
```

com `$1 = approved ? 'confirmed' : 'declined'`. Efeitos:

- Aprovação → `confirmed`; recusa → `declined`, e a vaga é **liberada automaticamente** (R05 conta só `pending` + `confirmed`).
- O `WHERE status = 'pending'` é o guard defensivo que **prepara R11**: se o ingresso já não está pendente (ex.: cancelado por F7), o callback não o altera. F7 adiciona, no mesmo seam, a revalidação do evento cancelado para a resposta tardia ser ignorada por completo.

### 3.4 Rotas

| Método | Rota | Auth | Respostas |
|--------|------|------|-----------|
| POST | `/purchases` | `authenticate` | 202 `{ticket}` · 400 `invalid_request` · 404 `event_not_available` · 409 `sold_out` |
| GET | `/me/tickets` | `authenticate` | 200 `{tickets:[...]}` · 401 `unauthorized` |

- `POST /purchases` corpo `{ eventId, cardNumber }`. Vincula o ingresso ao usuário autenticado (`participant_id = user.sub`). Sucesso: `202 { ticket }` com `status:'pending'` — o `202` espelha a natureza assíncrona da compra (R06) e alinha a vitrine com a API de parceiros (F5).
- Erros do `POST /purchases`, nesta ordem: cartão fora de 16 dígitos → `400 {"error":"invalid_request"}`; evento inexistente/rascunho/cancelado → `404 {"error":"event_not_available"}`; sem vaga → `409 {"error":"sold_out"}`. (A rota interna usa `400`; F5 mapeará os mesmos erros tipados para o contrato fixo `422/404/409` da API de parceiros.)
- `GET /me/tickets`: lista os ingressos do participante (`participant_id = user.sub`), ordenados por `created_at DESC`, cada um com o evento embutido (R09).

`PublicTicket` (JSON camelCase): `{ id, eventId, code, status, priceCents, checkedIn, createdAt, event: { id, name, startsAt, location } }`.

### 3.5 Vitrine com vagas (R07 — "Ingressos esgotados")

- F3 **estende** a vitrine pública `GET /events` (rota de F2) para incluir `availableSeats = capacity − countOccupiedSeats(eventId)` em cada evento. É **aditivo** (F2 continua passando; os campos existentes não mudam). A fronteira F2 §2 atribui a exibição de vagas/"Ingressos esgotados" a F3.
- A vitrine do frontend usa `availableSeats === 0` para exibir **"Ingressos esgotados"** no lugar do formulário de compra (R07).

### 3.6 Frontend

- Páginas novas:
  - `/account` — criar conta e entrar como **participante** (consumindo `POST /auth/signup` e `POST /auth/login` de F1).
  - `/me/tickets` — **"Meus ingressos"**: lista evento (nome, data), status (rótulo) e código de cada ingresso do participante (R09).
- Vitrine (`/`): para participante autenticado, cada evento publicado mostra preço, vagas disponíveis e um formulário de compra (cartão de 16 dígitos + botão "Comprar"); `availableSeats === 0` mostra "Ingressos esgotados". Visitante vê "Criar conta / Entrar" para comprar; o acesso de organizador continua disponível.
- Após a compra (`202`), o frontend navega para `/me/tickets`, onde o ingresso aparece `pendente`; recarregar mostra `confirmado`/`recusado` (R06/R08 — sem tempo real; "recarregar basta").
- `StatusLabel` estendido para os 5 status de ingresso.

### 3.7 Arquivos

- `apps/api/src/lib/tickets.ts` — **novo**: tipos (`TicketRow`, `TicketStatus`, `PublicTicket`, `TicketEvent`), `toPublicTicket`, `findTicketById`, `listTicketsByParticipant`, `purchaseTicket`, `applyGatewayDecision`, `registerTicketDecisionApplier`, `listPublishedEventsWithAvailability`; erros `EventNotAvailableError`, `SoldOutError`.
- `apps/api/src/routes/tickets.ts` — **novo**: `POST /purchases`, `GET /me/tickets`; registra o aplicador da decisão do gateway.
- `apps/api/src/routes/events.ts` — **alterado**: a vitrine `GET /events` inclui `availableSeats`.
- `apps/api/src/app.ts` — **alterado**: registra `ticketRoutes`.
- `apps/api/test/tickets.test.ts` — **novo**: testes de integração do contrato F3, incluindo a rajada de concorrência R07.
- Frontend: `apps/web/src/pages/{Account,MyTickets}.tsx` (novos), `Storefront.tsx`, `App.tsx`, `StatusLabel.tsx`, `format.ts`, `api.ts`, `index.css`.

## 4. Fora de escopo (desta feature)

- Rotas da API de parceiros (`/api/partner/*`, F5) — F3 entrega `purchaseTicket` para F5 consumir.
- Transições do cancelamento (`confirmed→refunded`, `pending→cancelled`) e ignorar a resposta tardia do gateway após cancelamento (F7).
- Check-in (F6) e painel (F8).
- Mais de um ingresso por compra, mapa de assentos, cancelamento/transferência pelo participante (fora de escopo do produto).
- Atualização em tempo real (recarregar a página para ver o status novo basta).
