# F8 — Painel — Spec

> Decisões técnicas da feature. Contexto: PRD §5 (F8) e §8 (cross-feature F8←F2/F3/F6), brief `specific.md` (R12), `PLANO.md` Fase 6 (Wave 4, paralela com F5/F6).
> Regra de ouro: **quem implementa não avalia** — este arquivo é do implementador; a avaliação é feita por agente separado.

## 1. Escopo

F8 provê **`dashboard`**: as métricas do evento exibidas na página de gestão, contando as vendas da vitrine e da API. Consome **`events`** (F2), **`tickets`** (F3) e **`check-in`** (F6).

- Rota `GET /organizer/events/:eventId/dashboard`, restrita ao organizador dono do evento.
- Seis números, conforme R12: **Confirmados**, **Pendentes**, **Check-ins**, **Vagas disponíveis**, **Receita**, **Estornados**.

## 2. Fronteira F8 × demais features

| Responsabilidade | Dono |
|------------------|------|
| Modelo `events` (lotação, preço, status) | F2 |
| Modelo `tickets` (status, `price_cents`, `checked_in`) | F3 |
| Flag `checked_in` (check-in) | F6 |
| Agregação e exposição das métricas (R12) | **F8** |

## 3. Decisões

### 3.1 Métricas (R12)

Uma única agregação em `lib/dashboard.ts`:

```sql
SELECT
  COUNT(*) FILTER (WHERE status = 'confirmed')::int                            AS confirmed,
  COUNT(*) FILTER (WHERE status = 'pending')::int                              AS pending,
  COUNT(*) FILTER (WHERE status = 'confirmed' AND checked_in)::int             AS checked_in,
  COUNT(*) FILTER (WHERE status = 'refunded')::int                             AS refunded,
  COALESCE(SUM(price_cents) FILTER (WHERE status = 'confirmed'), 0)::int       AS revenue_cents
FROM tickets WHERE event_id = $1
```

- **Confirmados** = ingressos `confirmed`, inclusive os que já passaram pelo check-in (R12 — `checked_in` não altera a contagem).
- **Pendentes** = ingressos `pending`.
- **Check-ins** = ingressos `confirmed` com `checked_in = true` (consome o flag de F6).
- **Estornados** = ingressos `refunded`.
- **Receita** = soma de `price_cents` dos ingressos `confirmed`. `price_cents` é o **snapshot do preço no momento de cada compra** (gravado por F3), então a receita usa o preço vigente em cada compra (R03/R12), não o preço atual do evento.
- **Vagas disponíveis** = `event.status === 'cancelled' ? 0 : Math.max(0, capacity − (confirmed + pending))` (R05). O `0` em evento cancelado e o `max` para nunca ficar negativo são defensivos.

### 3.2 Rota e formato

| Método | Rota | Auth | Respostas |
|--------|------|------|-----------|
| GET | `/organizer/events/:eventId/dashboard` | organizador + dono | `200 {dashboard:{...}}` |

Corpo `dashboard` (camelCase):

```json
{ "confirmed": 3, "pending": 0, "checkedIn": 1, "availableSeats": 0,
  "revenueCents": 35000, "refunded": 0 }
```

- O dono é garantido por `requireEventOwner` (R13).
- O painel conta as vendas dos **dois canais** (vitrine e API), pois lê a tabela `tickets` sem distinguir canal.

### 3.3 Frontend

- Na página de gestão (`/manage/:eventId`), o painel mostra os seis números com rótulos em português: **Confirmados**, **Pendentes**, **Check-ins**, **Vagas disponíveis**, **Receita** (formatada com `formatPrice`), **Estornados**.
- O painel é recarregado ao abrir a página e após cada ação relevante (o avaliador recarrega a página para ver o estado novo — "atualização em tempo real" está fora de escopo).

### 3.4 Arquivos

- `apps/api/src/lib/dashboard.ts` — **novo**: `computeDashboard(event)` e o tipo `DashboardMetrics`.
- `apps/api/src/routes/dashboard.ts` — **novo**: `GET /organizer/events/:eventId/dashboard`.
- `apps/api/src/app.ts` — **alterado**: registra `dashboardRoutes`.
- `apps/api/test/dashboard.test.ts` — **novo**: testes de integração do contrato F8.
- Frontend: `apps/web/src/pages/EventManage.tsx` — **alterado**: seção do painel.

## 4. Fora de escopo (desta feature)

- Escrever o flag de check-in (F6) — F8 só lê.
- Cancelamento (F7) — F8 só reflete o estado resultante (ex.: `refunded`, `availableSeats = 0` em cancelado).
- API de parceiros (F5).
- Gráficos/qualidade visual — nenhum critério avalia design.
