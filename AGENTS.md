# AGENTS.md — Catraca

Porta de entrada para agentes que trabalham neste repositório. Leia este arquivo antes de qualquer mudança.

## O que é este projeto

Catraca vende ingressos para eventos pequenos (shows em bar, workshops, meetups). É um MVP construído em **modo agente** seguindo SDD (Spec-Driven Development): cada feature tem spec, plano e contrato, é implementada por um agente e **avaliada por outro agente de contexto separado**.

## Regra de ouro

**Quem implementa não avalia.** O implementador de uma feature nunca escreve o relatório de avaliação dela. Avaliações são feitas por um agente com contexto vazio, contra o contrato da feature.

## Comandos do harness

| Comando | O que faz |
|---------|-----------|
| `make up` | Sobe tudo (db, api, web, gateway), aplica migrations e carrega a seed. |
| `make down` | Derruba tudo que a subida iniciou (containers, rede, volumes). |
| `make gates` | Roda os gates (testes automatizados) em ambiente isolado. Deve passar na `main`. |
| `make seed` | Recarrega a seed (idempotente): organizador A, organizador B, participante. |

Endereços: produto `$WEB=http://localhost:3000`, API de parceiros `$API=http://localhost:3001`, gateway interno em `3002`.

## Credenciais da seed (desenvolvimento)

- Organizador A: `org-a@catraca.test` / `senha-org-a`
- Organizador B: `org-b@catraca.test` / `senha-org-b`
- Participante: `participante@catraca.test` / `senha-participante`
- Chave de parceiro: `catraca_partner_key_dev_123456` (cabeçalho `X-Api-Key`)

## Regras do produto (brief)

As regras têm identificadores R01–R13 e estão no `specific.md` (na raiz) e resumidas no PRD (`docs/PRD.md`). Toda mudança de código deve preservar as regras listadas nos critérios de aceite do PRD.

## Mapa dos artefatos

- **PRD**: `docs/PRD.md`
- **Estado do projeto**: `docs/state.json`
- **Features** (spec, plano, contrato e relatórios): `features/<ID>/`
  - `F1-auth` (Contas e Acesso) · `F2-events` (Eventos) · `F3-tickets` (Ingressos e Compras) · `F4-gateway` (Gateway Simulado) · `F5-partner-api` (API de Parceiros) · `F6-checkin` (Check-in) · `F7-cancellation` (Cancelamento) · `F8-dashboard` (Painel)
- **Código**: `apps/api` (backend Fastify), `apps/web` (frontend React), `apps/gateway` (gateway simulado).
- **Harness**: `Makefile`, `docker-compose.yml`, `docker-compose.test.yml`, `scripts/`.

## Convenções

- Stack: Node.js 20 LTS + TypeScript. Backend Fastify, frontend React/Vite, banco PostgreSQL 16, gateway simulado em container próprio.
- R07 (não ultrapassar a lotação sob concorrência) é garantida com transação + `SELECT ... FOR UPDATE` na linha do evento.
- O gateway é assíncrono: a compra nasce `pending` e o status muda via callback. Após cancelamento do evento, resposta tardia do gateway é ignorada (R11).
- Relatórios de avaliação (`features/<ID>/reports/*.md`) são **imutáveis** depois do commit que os criou. Reprovação gera relatório novo, nunca edita o antigo.
