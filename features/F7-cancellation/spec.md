# F7 — Cancelamento — Spec

> Decisões técnicas da feature. Contexto: PRD §5 (F7) e §8 (cross-feature F7←F2/F3/F4), brief `specific.md` (R11 e R05), `PLANO.md` Fase 7 (Wave 5).
> Regra de ouro: **quem implementa não avalia** — este arquivo é do implementador; a avaliação é feita por agente separado.

## 1. Escopo

F7 provê **`cancellation`**: o cancelamento de um evento publicado, com a transição irreversível dos ingressos e a garantia de que a resposta tardia do gateway não altera nenhum status. Consome **`events`** (F2), **`tickets`** (F3) e **`payments`** (F4).

- O cancelamento é **atômico**: o evento vai de `published → cancelled` e, na mesma transação, os ingressos `confirmed → refunded` e `pending → cancelled`.
- É **irreversível**: evento cancelado sai da vitrine e da API, não vende, não edita, não republica nem recancela (R11).
- A **resposta tardia do gateway** é ignorada após o cancelamento (R11).

## 2. Fronteira F7 × demais features

| Responsabilidade | Dono |
|------------------|------|
| Modelo `events` + ciclo rascunho→publicado→cancelado e o guard `status` | F2 |
| Modelo `tickets` + transição `pending → confirmed/declined` | F3 |
| Decisão assíncrona do gateway + seam (`setGatewayDecisionApplier`) | F4 |
| Cancelar evento + transicionar ingressos + irreversibilidade (R11) | **F7** |
| Refletir o estado resultante (vitrine/API sem o evento, "Evento cancelado", Estornados, vagas zero) | F2/F5/F6/F8 |

F2 já entrega o esqueleto do cancelamento: a rota `POST /organizer/events/:eventId/cancel` muda só o `status` do evento (via `cancelEventRow`) e bloqueia editar (`event_cancelled`) e republicar (`invalid_transition`). **F7 completa esse esqueleto**: passa a transicionar os ingressos na mesma operação e a revalidar o estado do evento no seam de F4.

## 3. Decisões

### 3.1 Cancelamento atômico (R11 — transições em ≤ 10 s)

Nova capacidade `lib/cancellation.ts` com `cancelEvent(eventId)`:

```ts
cancelEvent(eventId):
  client = pool.connect(); BEGIN
  event = SELECT * FROM events WHERE id = $1 FOR UPDATE   // trava a linha (mesmo padrão de R07)
  if (!event || event.status !== 'published'):
      ROLLBACK; throw EventNotCancellableError
  UPDATE events SET status = 'cancelled', cancelled_at = now() WHERE id = $1
  UPDATE tickets SET status = 'refunded',  updated_at = now() WHERE event_id = $1 AND status = 'confirmed'
  UPDATE tickets SET status = 'cancelled', updated_at = now() WHERE event_id = $1 AND status = 'pending'
  COMMIT; return event (linha cancelada)
```

- **Só evento `published` é cancelável** (R11): rascunho, cancelado ou inexistente → `EventNotCancellableError` → a rota responde `409 {"error":"invalid_transition"}` (preserva o contrato de F2).
- **Transições exatas de R11**: `confirmed → refunded` e `pending → cancelled`. Ingressos `declined` (e os já terminais `refunded`/`cancelled`) **não são tocados**.
- **"Em até 10 segundos"** é satisfeito por construção: as transições acontecem **na mesma transação** e de forma síncrona, ficando observáveis imediatamente após o `COMMIT` — os 10 s do brief são o prazo de observação do avaliador, não um requisito de assincronia.
- O `SELECT ... FOR UPDATE` na linha do evento serializa o cancelamento com compras simultâneas: uma compra em andamento ou termina antes (ingresso `pending`/`confirmed` entra na transição) ou é rejeitada depois (`status !== 'published'`), nunca deixando ingresso "pendurado" fora das transições.

### 3.2 Resposta tardia do gateway é ignorada (R11, F7←F4)

F7 **reforça** `applyGatewayDecision` (de F3, em `lib/tickets.ts`) para revalidar o estado do evento antes de aplicar qualquer decisão:

```ts
applyGatewayDecision(ticketId, approved):
  ticket = findTicketById(ticketId)
  if (!ticket) return
  event = findEventById(ticket.event_id)
  if (!event || event.status === 'cancelled') return   // resposta tardia ignorada (R11)
  status = approved ? 'confirmed' : 'declined'
  UPDATE tickets SET status = $1, updated_at = now()
   WHERE id = $2 AND status = 'pending'                // guarda atômica (já existente em F3)
```

Duas camadas de defesa, ambas necessárias e complementares:

1. **Guarda atômica `WHERE status = 'pending'`** (herdada de F3): após o cancelamento, nenhum ingresso está `pending` (todos viraram `cancelled`/`refunded`/permaneceram `declined`), então um callback tardio **não casa** com linha alguma. É o que torna a garantia imune a corridas.
2. **Revalidação do evento** (adicionada por F7): se o evento está `cancelled`, o callback é descartado **por completo**, mesmo para um ingresso que por qualquer razão ainda não fosse `pending`. Deixa o "ignorar resposta tardia" explícito e testável no seam que F3/F4 já haviam delegado a F7.

`registerTicketDecisionApplier` (F3) não muda: continua registrando o aplicador que chama `applyGatewayDecision`. O comportamento "ignorar após cancelar" passa a valer tanto em produção quanto nos testes.

### 3.3 Rota

| Método | Rota | Auth | Respostas |
|--------|------|------|-----------|
| POST | `/organizer/events/:eventId/cancel` | organizador + dono | 200 `{event}` · 409 `invalid_transition` |

- A rota **já existia** (F2). F7 troca o corpo: em vez de `cancelEventRow`, chama `cancelEvent(event.id)` e mapeia `EventNotCancellableError` → `409 {"error":"invalid_transition"}`.
- Sucesso: `200 { event }` com `status:"cancelled"` e `cancelledAt` não-nulo (a serialização `PublicEvent` de F2 já inclui os dois campos).
- O dono é garantido por `requireEventOwner` (R13); visitante → `401`, participante/outro organizador → `403` (inalterado).

### 3.4 Frontend

Nenhuma página nova. A página de gestão (`/manage/:eventId`) já vem de F2/F6/F8 com tudo o que o cancelamento precisa refletir:

- o botão "Cancelar evento" já dispara `POST /organizer/events/:eventId/cancel` e recarrega o evento/painel;
- `canEdit`/`canPublish`/`canCancel` já desabilitam editar/publicar/cancelar quando `status === 'cancelled'` (R11);
- o check-in já mostra "Evento cancelado" no lugar do campo (F6, R10);
- o painel já exibe "Estornados" (`refunded`, F8) e "Vagas disponíveis" (`0` em cancelado, R05).

O trabalho de F7 no frontend é **verificação** (garantir que o estado cancelado se reflete), não código novo.

### 3.5 Arquivos

- `apps/api/src/lib/cancellation.ts` — **novo**: `cancelEvent(eventId)` e o erro `EventNotCancellableError`.
- `apps/api/src/lib/tickets.ts` — **alterado**: `applyGatewayDecision` passa a revalidar o evento (resposta tardia ignorada — R11); importa `findEventById`.
- `apps/api/src/routes/events.ts` — **alterado**: a rota `cancel` delega a `cancelEvent` e mapeia `EventNotCancellableError` → `409 invalid_transition`; deixa de chamar `cancelEventRow`.
- `apps/api/src/lib/events.ts` — **opcional**: `cancelEventRow` fica sem chamador (removível).
- `apps/api/test/cancellation.test.ts` — **novo**: testes de integração do contrato F7.
- Frontend: **sem mudança** (verificação apenas).

## 4. Fora de escopo (desta feature)

- Gateway e tabela de decisão (F4) — F7 só revalida no seam que F4 expõe.
- API de parceiros (F5), check-in (F6) e painel (F8) — F7 produz o estado que eles refletem; não altera as suas superfícies.
- Cancelamento/transferência de ingresso pelo participante (fora do produto).
- E-mail/notificações e atualização em tempo real (fora do produto).
