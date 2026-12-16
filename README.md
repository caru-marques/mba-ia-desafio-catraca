# Catraca

Venda de ingressos para eventos pequenos (shows em bar, workshops, meetups). MVP construído em modo agente, seguindo SDD (Spec-Driven Development): cada feature tem spec, plano e contrato, é implementada por um agente e avaliada por outro de contexto separado.

## Como rodar

Pré-requisitos: **Docker** com **Docker Compose** (plugin `docker compose` ou binário `docker-compose`), **Git** e **Node.js 20 LTS**. O produto roda inteiro em containers — nenhum runtime além do Node precisa ser instalado na máquina.

| Comando | O que faz |
|---------|-----------|
| `make up` | Sobe tudo (build, banco, api, web, gateway), aplica as migrations e carrega a seed. É o único passo a partir de um clone limpo. |
| `make down` | Derruba tudo que a subida iniciou (containers, rede e volumes). |
| `make gates` | Roda os gates (testes automatizados, unit + integração) em ambiente isolado. |
| `make seed` | Recarrega a seed (idempotente): dois organizadores e um participante. |

## Endereços

| Serviço | Endereço |
|---------|----------|
| Produto (vitrine / área do organizador) | `$WEB = http://localhost:3000` |
| API de parceiros | `$API = http://localhost:3001` (rotas `/api/partner/*`) |
| Gateway de pagamento simulado | `http://localhost:3002` (interno, não exposto) |

## Credenciais

Contas da seed (desenvolvimento):

| Papel | E-mail | Senha |
|-------|--------|-------|
| Organizador A | `org-a@catraca.test` | `senha-org-a` |
| Organizador B | `org-b@catraca.test` | `senha-org-b` |
| Participante | `participante@catraca.test` | `senha-participante` |

Chave de parceiro (API de parceiros): `catraca_partner_key_dev_123456`, enviada no cabeçalho `X-Api-Key`.

## Mapa dos artefatos

| Artefato | Onde |
|----------|------|
| PRD | [docs/PRD.md](docs/PRD.md) |
| Estado do projeto (status por feature + relatório mais recente) | [docs/state.json](docs/state.json) |
| Porta de entrada dos agentes (comandos + regras + mapa) | [AGENTS.md](AGENTS.md) |
| Spec, plano, contrato e relatórios de cada feature | [features/](features/) — `features/F1-auth/` … `features/F8-dashboard/` (cada uma com `spec.md`, `plan.md`, `contract.md` e `reports/`) |
| Código | [apps/api](apps/api) (backend Fastify), [apps/web](apps/web) (frontend React), [apps/gateway](apps/gateway) (gateway simulado) |
| Harness | [Makefile](Makefile), `docker-compose.yml`, `docker-compose.test.yml`, [scripts/](scripts/) |

### PRs da wave paralela

A **Wave 4 (F5 + F6 + F8)** foi entregue em paralelo, cada feature em sua branch, integrada à `main` por PR:

| Feature | Branch | PR |
|---------|--------|----|
| F5 — API de Parceiros | `feat/f5-partner-api` | [#1](https://github.com/caru-marques/mba-ia-desafio-catraca/pull/1) |
| F6 — Check-in | `feat/f6-checkin` | [#2](https://github.com/caru-marques/mba-ia-desafio-catraca/pull/2) |
| F8 — Painel | `feat/f8-dashboard` | [#3](https://github.com/caru-marques/mba-ia-desafio-catraca/pull/3) |

## Decisões

- **Stack**: monorepo Node.js 20 LTS + TypeScript.
  - Backend: **Fastify** (API interna + API de parceiros).
  - Frontend: **React 18 + Vite**, servido por nginx no container `web` (proxy `/api` → `api`).
  - Banco: **PostgreSQL 16** (necessário para o lock transacional que garante R07 sob concorrência).
  - Gateway: **container próprio** `gateway` (Node), com webhook de callback — fiel ao "gateway externo".
- **Orquestração**: Docker Compose. Comandos via **Makefile** (`make up`, `make down`, `make gates`, `make seed`).
- **R07 (concorrência)**: transação com `SELECT ... FOR UPDATE` na linha do evento + recontagem de vagas ocupadas → nunca ultrapassa a lotação. Provado por teste automatizado + rajada do passo 15.
- **Gateway assíncrono (R06/R08/R11)**: compra nasce `pending`; o gateway responde após o atraso da regra do cartão via callback; um worker no `api` aplica `confirmed`/`declined`. Após cancelamento, o callback ignora qualquer resposta tardia (R11).
- **Isolamento da avaliação**: implementador e avaliador são agentes/sessões de contexto separados; o avaliador roda o contrato e gera `report.md` novo, que nunca é editado depois do commit.

## Regras de entrega

- Um projeto por repositório.
- Os PRs da wave paralela continuam visíveis no GitHub (as branches podem ser apagadas depois do merge).
