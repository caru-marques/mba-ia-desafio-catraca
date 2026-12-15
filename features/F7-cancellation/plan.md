# F7 — Cancelamento — Plano

> Etapas de execução (Wave 5, branch `feat/f7-cancellation`). Regra de ouro: **quem implementa não avalia** — este plano não inclui relatório de avaliação.

## Etapa 1 — Artefatos (spec, plano, contrato)

- [x] Ler contexto: `AGENTS.md`, `specific.md` (R11, R05), PRD §5/§8/§9, `PLANO.md` (Fase 7) e o código de F2/F3/F4.
- [x] `spec.md` — decisões técnicas (cancelamento atômico, revalidação do evento no seam, rota, arquivos).
- [x] `plan.md` — este arquivo.
- [x] `contract.md` — pré-requisitos, itens verificáveis e mapeamento critério→item.

## Etapa 2 — Backend (`apps/api`)

- [ ] `lib/cancellation.ts`: `cancelEvent(eventId)` — transação com `SELECT ... FOR UPDATE` no evento, guarda `status === 'published'` (`EventNotCancellableError`), marca o evento `cancelled` e transiciona `confirmed → refunded` / `pending → cancelled`.
- [ ] `lib/tickets.ts`: `applyGatewayDecision` passa a revalidar o evento (se `cancelled`, ignora a resposta tardia — R11), mantendo o `WHERE status = 'pending'`.
- [ ] `routes/events.ts`: a rota `POST /organizer/events/:eventId/cancel` delega a `cancelEvent` e mapeia `EventNotCancellableError` → `409 invalid_transition`.
- [ ] Remover (ou deixar sem chamador) `cancelEventRow` em `lib/events.ts`.

## Etapa 3 — Testes automatizados

- [ ] `apps/api/test/cancellation.test.ts` cobrindo: só publicado é cancelável; `confirmed → refunded`; `pending → cancelled`; `declined` intocado; resposta tardia do gateway não muda nenhum status; cancelar rascunho/cancelado → `409`; escopo de organizador (R13).

## Etapa 4 — Frontend (`apps/web`) — verificação

- [ ] Confirmar que `EventManage.tsx` já reflete o estado cancelado (desabilita editar/publicar/cancelar, check-in "Evento cancelado", painel com Estornados e vagas zero). Sem código novo.

## Etapa 5 — Verificação

- [ ] `make gates` passa (suíte nova + regressões de F2/F3/F4/F5/F6/F8).
- [ ] `make up` + fluxo manual via `curl` (cancelar publicado → transições em ≤ 10 s; irreversível; resposta tardia ignorada).
- [ ] `make down` (limpeza).

## Etapa 6 — Avaliação independente (agente separado)

- [ ] Avaliar contra `contract.md` por agente de contexto vazio, gerando `reports/*.md` (nunca editado pós-commit).
- [ ] Corrigir reprovações, reavaliar até aprovar; abrir PR e integrar à `main`.

## Fora do escopo de F7

- Gateway (F4), API de parceiros (F5), check-in (F6), painel (F8) — F7 só produz o estado que eles refletem.
- Cancelamento/transferência de ingresso pelo participante (fora do produto).
