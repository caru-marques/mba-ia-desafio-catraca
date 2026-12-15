# F3 — Ingressos e Compras — Plano

> Etapas de execução (Wave 3, branch `feat/f3-tickets`). Regra de ouro: **quem implementa não avalia** — este plano não inclui relatório de avaliação.

## Etapa 1 — Artefatos (spec, plano, contrato)

- [x] Ler contexto: `AGENTS.md`, `specific.md` (R05–R09), PRD §5/§8/§9, `PLANO.md` (Fase 5) e o scaffold de F1/F2/F4.
- [x] `spec.md` — decisões técnicas (modelo, concorrência R07, applier R08, rotas, frontend).
- [x] `plan.md` — este arquivo.
- [x] `contract.md` — pré-requisitos, itens verificáveis (comando/efeito + saída esperada) e mapeamento critério→item.

## Etapa 2 — Backend (`apps/api`)

- [x] `lib/tickets.ts`: tipos (`TicketRow`, `TicketStatus`, `PublicTicket`, `TicketEvent`), `toPublicTicket`, `findTicketById`, `listTicketsByParticipant`, `purchaseTicket` (transação com `SELECT ... FOR UPDATE` + recontagem), `applyGatewayDecision`, `registerTicketDecisionApplier`, `listPublishedEventsWithAvailability`, erros `EventNotAvailableError`/`SoldOutError`.
- [x] `routes/tickets.ts`: `POST /purchases` (202/400/404/409) e `GET /me/tickets`; o aplicador da decisão do gateway é registrado no startup (`server.ts`) e no teste de F3 — não no `buildApp` — para preservar o aplicador padrão do teste de F4.
- [x] `routes/events.ts`: vitrine `GET /events` passa a incluir `availableSeats` (aditivo, sem quebrar F2).
- [x] `app.ts`: registra `ticketRoutes`.

## Etapa 3 — Testes automatizados

- [x] `apps/api/test/tickets.test.ts` cobrindo o contrato: compra nasce pendente (R06), validação de cartão antes de criar ingresso, só publicado/não cancelado aceita (R02), recusa libera vaga (R08), código único e "Meus ingressos" com isolamento (R09), guard de lotação via ocupadas (R03), e a **rajada de concorrência** (30 compras simultâneas → 5 criadas + 25 `sold_out`, ocupadas nunca > lotação — R07).

## Etapa 4 — Frontend (`apps/web`)

- [x] `pages/Account.tsx` — criar conta / entrar como participante (signup seguido de login, pois F1 não abre sessão no signup).
- [x] `pages/MyTickets.tsx` — "Meus ingressos" (evento, status, código — R09).
- [x] `pages/Storefront.tsx` — formulário de compra por evento (cartão + "Comprar"), vagas disponíveis e "Ingressos esgotados" (R07), navegação para conta/meus ingressos.
- [x] `App.tsx`/`router.ts` — rotas `/account` e `/me/tickets`; `StatusLabel.tsx` — 5 status de ingresso; `index.css` conforme necessário; `nginx.conf` — proxy `/purchases` e `/me/`.

## Etapa 5 — Verificação

- [x] `make gates` passa (49 testes, 6 arquivos).
- [x] `make up` + fluxo manual via `curl`: compra pendente → confirmada (cartão `0001`), recusa libera vaga, `sold_out` sem vaga, rajada de 30 compras simultâneas (5×202/25×409), "Meus ingressos" e isolamento.
- [x] `make down` (limpeza).

## Etapa 6 — Avaliação independente (agente separado)

- [ ] Avaliar contra `contract.md` por agente de contexto vazio, gerando `reports/*.md` (nunca editado pós-commit).
- [ ] Corrigir reprovações, reavaliar até aprovar; abrir PR e integrar à `main`.

## Fora do escopo de F3

- Rotas da API de parceiros (F5), transições do cancelamento/resposta tardia (F7), check-in (F6), painel (F8).
