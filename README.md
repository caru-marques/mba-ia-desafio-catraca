# Catraca

Venda de ingressos para eventos pequenos (shows em bar, workshops, meetups). MVP construído em modo agente, seguindo SDD (Spec-Driven Development): cada feature tem spec, plano e contrato, é implementada por um agente e avaliada por outro de contexto separado.

> Seções como "Como rodar", "Endereços", "Mapa dos artefatos" e "Regras de entrega" são preenchidas nas fases finais. Por enquanto, este arquivo registra as decisões técnicas da Fase 0 e as credenciais da seed.

## Decisões

- **Stack**: monorepo Node.js 20 LTS + TypeScript.
  - Backend: **Fastify** (API interna + API de parceiros).
  - Frontend: **React 18 + Vite**, servido por nginx no container `web` (proxy `/api` → `api`).
  - Banco: **PostgreSQL 16** (necessário para o lock transacional que garante R07 sob concorrência).
  - Gateway: **container próprio** `gateway` (Node), com webhook de callback — fiel ao "gateway externo".
- **Orquestração**: Docker Compose. Comandos via **Makefile** (`make up`, `make down`, `make gates`, `make seed`).
- **Endereços**: `$WEB=http://localhost:3000` (web), `$API=http://localhost:3001` (api, rotas `/api/partner/*`), gateway interno em `3002` (não exposto).
- **R07 (concorrência)**: transação com `SELECT ... FOR UPDATE` na linha do evento + recontagem de vagas ocupadas → nunca ultrapassa a lotação. Provado por teste automatizado + rajada do passo 15.
- **Gateway assíncrono (R06/R08/R11)**: compra nasce `pending`; o gateway responde após o atraso da regra do cartão via callback; um worker no `api` aplica `confirmed`/`declined`. Após cancelamento, o callback ignora qualquer resposta tardia (R11).
- **Isolamento da avaliação**: implementador e avaliador são agentes/sessões de contexto separados; o avaliador roda o contrato e gera `report.md` novo, que nunca é editado depois do commit.

## Credenciais

Contas da seed (desenvolvimento):

| Papel | E-mail | Senha |
|-------|--------|-------|
| Organizador A | `org-a@catraca.test` | `senha-org-a` |
| Organizador B | `org-b@catraca.test` | `senha-org-b` |
| Participante | `participante@catraca.test` | `senha-participante` |

Chave de parceiro (API de parceiros): `catraca_partner_key_dev_123456`, enviada no cabeçalho `X-Api-Key`.
