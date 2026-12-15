# F8 — Painel — Plano

> Etapas de execução (Wave 4, branch `feat/f8-dashboard`, em paralelo com F5/F6). Regra de ouro: **quem implementa não avalia** — este plano não inclui relatório de avaliação.

## Etapa 1 — Artefatos (spec, plano, contrato)

- [x] Ler contexto: `AGENTS.md`, `specific.md` (R12), PRD §5/§8/§9, `PLANO.md` (Fase 6) e o código de F2/F3/F6.
- [x] `spec.md` — decisões técnicas (as seis métricas, agregação, rota).
- [x] `plan.md` — este arquivo.
- [x] `contract.md` — pré-requisitos, itens verificáveis e mapeamento critério→item.

## Etapa 2 — Backend (`apps/api`)

- [x] `lib/dashboard.ts`: `computeDashboard(event)` (uma agregação SQL + vagas disponíveis conforme R05).
- [x] `routes/dashboard.ts`: `GET /organizer/events/:eventId/dashboard` (organizador + dono).
- [x] `app.ts`: registra `dashboardRoutes`.

## Etapa 3 — Testes automatizados

- [x] `apps/api/test/dashboard.test.ts` cobrindo as seis métricas, a receita por preço vigente, e as vagas disponíveis (inclusive zero em cancelado).

## Etapa 4 — Frontend (`apps/web`)

- [x] `pages/EventManage.tsx`: seção do painel com os seis números (rótulos em português + `formatPrice` na receita).

## Etapa 5 — Verificação

- [x] `make gates` passa.
- [x] `make up` + fluxo manual via `curl` (as seis métricas, preço vigente, cancelado).
- [x] `make down` (limpeza).

## Etapa 6 — Avaliação independente (agente separado)

- [ ] Avaliar contra `contract.md` por agente de contexto vazio, gerando `reports/*.md` (nunca editado pós-commit).
- [ ] Corrigir reprovações, reavaliar até aprovar; abrir PR e integrar à `main`.

## Fora do escopo de F8

- Check-in (F6) e cancelamento (F7) — F8 só lê o estado que eles produzem; API de parceiros (F5).
