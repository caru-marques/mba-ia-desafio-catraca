# F1 — Contas e Acesso — Plano

Etapas de execução (Wave 1, branch `feat/f1-auth`).

- [x] Ler o contexto: `AGENTS.md`, `specific.md` (R13, "Quem usa"), PRD §5/§7/§8/§9, `PLANO.md` (Fase 3) e o scaffold existente (`lib/auth.ts`, `config.ts`, migration `001_init.sql`, `scripts/seed.js`, `app.ts`, `db.ts`, `lib/ids.ts`).
- [x] Escrever `spec.md` (decisões técnicas) e `contract.md` (itens verificáveis + mapeamento critérios → itens).
- [ ] Implementar identidade: `newUserId()` em `lib/ids.ts`, `lib/users.ts`, e as rotas `signup`/`login`/`logout`/`me` em `routes/auth.ts`.
- [ ] Implementar autorização: `middleware/auth.ts` (`authenticate`, `requireOrganizer`, `requireEventOwner`) e as rotas `/organizer/area` e `/organizer/events/:eventId`.
- [ ] Registrar `authRoutes` em `app.ts`.
- [ ] Escrever `apps/api/test/auth.test.ts` cobrindo os itens do contrato.
- [ ] Rodar `make gates` (docker isolado) e ajustar até passar.
- [ ] (Conferência extra) `make up` + curl nos itens verificáveis do contrato.

Commits incrementais: (1) spec/plan/contract; (2) implementação; (3) testes passando.
