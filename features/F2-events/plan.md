# F2 — Eventos — Plano

> Etapas de execução (Wave 2, branch `feat/f2-events`). Regra de ouro: **quem implementa não avalia** — este plano não inclui relatório de avaliação.

## Etapa 1 — Artefatos (spec, plano, contrato)

- [x] Ler contexto: `AGENTS.md`, `specific.md` (R01–R04, R13), PRD §5/§8/§9, `PLANO.md` (Fase 4) e o scaffold de F1/F4.
- [x] `spec.md` — decisões técnicas (modelo, validação, ciclo de vida, guard R03, rotas, frontend).
- [x] `plan.md` — este arquivo.
- [x] `contract.md` — pré-requisitos, itens verificáveis (comando/efeito + saída esperada) e mapeamento critério→item.

## Etapa 2 — Backend (`apps/api`)

- [x] `lib/events.ts`: tipos (`EventRow`, `PublicEvent`, `EventStatus`), `toPublicEvent`, `findEventById`, `listOrganizerEvents`, `listPublishedEvents`, `countOccupiedSeats`, `insertEvent`, `updateEventRow`, `publishEventRow`, `cancelEventRow`.
- [x] `middleware/auth.ts`: importa `EventRow`/`findEventById` de `lib/events` (remove definição local; `requireEventOwner` inalterado).
- [x] `routes/events.ts`: vitrine pública + CRUD + publicar/cancelar + validação R01/R03.
- [x] `routes/auth.ts`: remove o stub `GET /organizer/events/:eventId` (substituído por F2).
- [x] `app.ts`: registra `eventRoutes`.
- [x] `vitest.config.ts` + `Dockerfile`: `fileParallelism: false` e cópia do config no target `test`.

## Etapa 3 — Testes automatizados

- [x] `apps/api/test/events.test.ts` cobrindo o contrato: criação (R01), escopo (R13), vitrine (R02), ciclo publicar/cancelar (R02), edição e guard de lotação (R01/R03).

## Etapa 4 — Frontend (`apps/web`)

- [x] Roteamento SPA + sessão (`router.ts`, `session.tsx`, `api.ts`, `format.ts`).
- [x] Páginas: vitrine (`/`), login (`/login`), área do organizador (`/manage`), página de gestão (`/manage/:eventId`, R04).
- [x] `nginx.conf`: proxy das rotas da API (`/auth/`, `/organizer/`, `/events`, `/api/`) para o serviço `api`.

## Etapa 5 — Verificação

- [x] `make gates` passa (42 testes, 5 arquivos).
- [x] `make up` + fluxo manual via `curl`: criação (rascunho), data passada rejeitada, vitrine antes/depois de publicar, página de gestão servida pelo web.
- [x] `make down` (limpeza).

## Etapa 6 — Avaliação independente (agente separado)

- [x] Avaliar contra `contract.md` por agente de contexto vazio, gerando `reports/*.md` (nunca editado pós-commit).
- [x] Corrigir reprovações, reavaliar até aprovar; abrir PR e integrar à `main`.

## Fora do escopo de F2

- Ingressos/compra/vagas (F3), transições de ingresso no cancelamento (F7), check-in (F6), painel (F8), API de parceiros (F5).
