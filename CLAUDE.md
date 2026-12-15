# CLAUDE.md

Este arquivo existe para ferramentas que leem `CLAUDE.md`. A porta de entrada deste projeto é o [AGENTS.md](./AGENTS.md): leia-o primeiro.

Resumo dos pontos que não podem ser ignorados:

- **Quem implementa não avalia**: avaliação de feature é feita por agente separado, contra o contrato.
- Comandos do harness: `make up`, `make down`, `make gates`, `make seed`.
- Regras de produto R01–R13 estão no `specific.md` e no `docs/PRD.md`.
- R07 (concorrência) e R11 (cancelamento vs gateway tardio) têm tratamento específico descrito no AGENTS.md.
