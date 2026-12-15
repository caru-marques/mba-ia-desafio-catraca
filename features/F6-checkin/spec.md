# F6 — Check-in — Spec

> Decisões técnicas da feature. Contexto: PRD §5 (F6) e §8 (cross-feature F6←F2/F3), brief `specific.md` (R10), `PLANO.md` Fase 6 (Wave 4, paralela com F5/F8).
> Regra de ouro: **quem implementa não avalia** — este arquivo é do implementador; a avaliação é feita por agente separado.

## 1. Escopo

F6 provê **`check-in`**: a validação de um código de ingresso na página de gestão do evento, seguindo a **ordem exata** das mensagens de R10. Consome **`events`** (F2) e **`tickets`** (F3).

- Rota `POST /organizer/events/:eventId/check-in` com corpo `{ code }`, restrita ao organizador dono do evento.
- O check-in **não é um status**: é o flag `checked_in` (booleano) na tabela `tickets`, à parte do `status`.
- A decisão segue a lista de R10, na ordem.

## 2. Fronteira F6 × demais features

| Responsabilidade | Dono |
|------------------|------|
| Modelo `events` + ciclo de vida + escopo de organizador | F2 |
| Modelo `tickets` + `status` + `code` + `checked_in` | F3 |
| Ordem das mensagens de R10 e o flag `checked_in` | **F6** |
| Painel que conta check-ins (R12) | F8 (consome `checked_in`) |

## 3. Decisões

### 3.1 A ordem de R10 é o contrato

A primeira situação verdadeira, **nesta ordem**, define a mensagem:

1. O código não existe ou é de outro evento → **"Ingresso inválido para este evento"**
2. O evento está cancelado → **"Evento cancelado"**
3. O ingresso não está confirmado → **"Ingresso não confirmado"**
4. O ingresso já passou pelo check-in → **"Ingresso já utilizado"**
5. Nenhuma das anteriores → **"Entrada liberada"**

Implementação em `lib/checkin.ts`:

```ts
checkIn(event, code):
  ticket = SELECT ... FROM tickets WHERE code = $1 AND event_id = $2
  if (!ticket) return 'Ingresso inválido para este evento'   // 1
  if (event.status === 'cancelled') return 'Evento cancelado' // 2
  if (ticket.status !== 'confirmed') return 'Ingresso não confirmado' // 3
  if (ticket.checked_in) return 'Ingresso já utilizado'       // 4
  UPDATE tickets SET checked_in = true ... WHERE id = $1
  return 'Entrada liberada'                                    // 5
```

- O passo 1 consulta por `code` **e** `event_id`: um código de outro evento não é encontrado e cai no mesmo "Ingresso inválido para este evento".
- O passo 2 vem **depois** do 1: um código inválido em evento cancelado ainda responde "Ingresso inválido para este evento" (a ordem de R10 manda).
- "Entrada liberada" é a única mensagem que **escreve** no banco (`checked_in = true`).

### 3.2 Rota

| Método | Rota | Auth | Respostas |
|--------|------|------|-----------|
| POST | `/organizer/events/:eventId/check-in` | organizador + dono | `200 {message}` · `400 invalid_request` (sem `code`) |

- Corpo `{ code }`; `code` vazio → `400 {"error":"invalid_request"}`. A entrada é normalizada com `trim` + `toUpperCase` (os códigos são 8 chars maiúsculos; a normalização perdoa colagem em minúsculas).
- Sucesso retorna sempre `200 { message }` — as mensagens de R10 são desfechos de negócio, não erros HTTP.
- O dono é garantido por `requireEventOwner` (F2), o que também cobre R13 (organizador não opera evento de outro).

### 3.3 Evento cancelado e o campo

R10 permite que, em evento cancelado, a mensagem "Evento cancelado" apareça **no lugar do campo** de check-in. O frontend faz isso: se `event.status === 'cancelled'`, renderiza a mensagem "Evento cancelado" em vez do formulário. A rota também trata o caso (passo 2), então a regra vale em ambas as formas.

### 3.4 Arquivos

- `apps/api/src/lib/checkin.ts` — **novo**: `checkIn(event, code)` e o tipo `CheckInMessage`.
- `apps/api/src/routes/checkin.ts` — **novo**: `POST /organizer/events/:eventId/check-in`.
- `apps/api/src/app.ts` — **alterado**: registra `checkinRoutes`.
- `apps/api/test/checkin.test.ts` — **novo**: testes de integração do contrato F6 (as 5 mensagens de R10 na ordem).
- Frontend: `apps/web/src/pages/EventManage.tsx` — **alterado**: seção de check-in (formulário de código + mensagem; "Evento cancelado" no lugar do campo quando cancelado).

## 4. Fora de escopo (desta feature)

- Painel que conta os check-ins (F8) — F6 só escreve/lê o flag `checked_in`.
- Cancelamento e transições de ingresso (F7).
- API de parceiros (F5).
- Qualquer outro status ou efeito além de `checked_in` e a mensagem.
