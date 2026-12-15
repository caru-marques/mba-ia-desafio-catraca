# F6 — Check-in — Plano

> Etapas de execução (Wave 4, branch `feat/f6-checkin`, em paralelo com F5/F8). Regra de ouro: **quem implementa não avalia** — este plano não inclui relatório de avaliação.

## Etapa 1 — Artefatos (spec, plano, contrato)

- [x] Ler contexto: `AGENTS.md`, `specific.md` (R10), PRD §5/§8/§9, `PLANO.md` (Fase 6) e o código de F2/F3.
- [x] `spec.md` — decisões técnicas (ordem de R10, rota, flag `checked_in`).
- [x] `plan.md` — este arquivo.
- [x] `contract.md` — pré-requisitos, itens verificáveis e mapeamento critério→item.

## Etapa 2 — Backend (`apps/api`)

- [x] `lib/checkin.ts`: `checkIn(event, code)` seguindo a ordem exata de R10 e marcando `checked_in = true` só em "Entrada liberada".
- [x] `routes/checkin.ts`: `POST /organizer/events/:eventId/check-in` (organizador + dono), corpo `{ code }` → `{ message }`.
- [x] `app.ts`: registra `checkinRoutes`.

## Etapa 3 — Testes automatizados

- [x] `apps/api/test/checkin.test.ts` cobrindo as 5 mensagens de R10 na ordem, o caso do evento cancelado e a escrita do flag.

## Etapa 4 — Frontend (`apps/web`)

- [x] `pages/EventManage.tsx`: seção de check-in (campo de código + botão + mensagem); em evento cancelado, "Evento cancelado" no lugar do campo.

## Etapa 5 — Verificação

- [x] `make gates` passa.
- [x] `make up` + fluxo manual via `curl` (as 5 mensagens na ordem, evento cancelado, flag).
- [x] `make down` (limpeza).

## Etapa 6 — Avaliação independente (agente separado)

- [ ] Avaliar contra `contract.md` por agente de contexto vazio, gerando `reports/*.md` (nunca editado pós-commit).
- [ ] Corrigir reprovações, reavaliar até aprovar; abrir PR e integrar à `main`.

## Fora do escopo de F6

- Painel contando check-ins (F8), cancelamento (F7), API de parceiros (F5).
