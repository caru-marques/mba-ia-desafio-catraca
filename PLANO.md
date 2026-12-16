# Plano de Implementação — Catraca

> Plano de trabalho para o desafio "Catraca: do brief ao produto em modo agente".
> Cada item é um checkbox. A ordem respeita as waves do PRD e a regra de ouro do handoff: **quem implementa não avalia**.

---

## 0. Decisões técnicas (registrar no README em "Decisões")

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

---

## 1. Estrutura de artefatos (alvo)

```
catraca/
├── README.md              # Como rodar, endereços, credenciais, mapa, decisões, regras de entrega
├── AGENTS.md              # porta de entrada dos agentes (comandos + mapa + regras)
├── CLAUDE.md              # aponta para AGENTS.md (se a ferramenta o usar)
├── Makefile               # up / down / gates / seed
├── docker-compose.yml
├── docs/
│   ├── PRD.md             # PRD (features, provides/consumes, grafo, waves, critérios, fora de escopo)
│   └── state.json         # arquivo de estado do projeto
├── features/
│   ├── F1-auth/           # spec.md, plan.md, contract.md, reports/*.md
│   ├── F2-events/
│   ├── F3-tickets/
│   ├── F4-gateway/
│   ├── F5-partner-api/
│   ├── F6-checkin/
│   ├── F7-cancellation/
│   └── F8-dashboard/
├── apps/
│   ├── api/               # backend Fastify
│   ├── web/               # frontend React
│   └── gateway/           # gateway simulado
├── packages/              # código compartilhado (tipos, db, testes)
└── scripts/               # seed, migrate, helpers
```

---

## 2. Divisão em features (PRD)

| ID | Feature | Provê (`provides`) | Consome (`consumes`) |
|----|---------|--------------------|----------------------|
| F1 | Contas e Acesso | `identity` (sessão, conta de participante), `authorization` (escopo de organizador) | — |
| F2 | Eventos | `events` (modelo + ciclo de vida: rascunho→publicado→cancelado) | `identity`, `authorization` (F1) |
| F3 | Ingressos e Compras | `tickets` (ciclo pending→confirmed/declined/refunded/cancelled, código único, ocupação de vaga) | `events` (F2), `identity` (F1), `payments` (F4) |
| F4 | Gateway Simulado | `payments` (decisão assíncrona por final do cartão) | — |
| F5 | API de Parceiros | `partner-api` (contrato fixo HTTP) | `events` (F2), `tickets` (F3) |
| F6 | Check-in | `check-in` (validação de código na ordem de R10) | `events` (F2), `tickets` (F3) |
| F7 | Cancelamento | `cancellation` (cancela evento, transiciona ingressos, irreversível) | `events` (F2), `tickets` (F3), `payments` (F4) |
| F8 | Painel | `dashboard` (métricas do evento) | `events` (F2), `tickets` (F3), `check-in` (F6) |

### Grafo de dependências

```
F1 ──► F2 ──► F3 ──► F5 (API parceiros)
                 ├──► F6 (check-in) ──► F8 (painel)
                 └──► F7 (cancelamento)
F4 ──► F3
F4 ──► F7
```

### Waves

- **Wave 1 (PARALELA — prova de paralelismo): F1 + F4** — sem dependências, rodam em branches/worktrees separados ao mesmo tempo.
- **Wave 2: F2** — depende de F1.
- **Wave 3: F3** — depende de F2 e F4.
- **Wave 4 (PARALELA): F5 + F6 + F8** — dependem de F2/F3, rodam em paralelo.
- **Wave 5: F7** — depende de F2, F3 e F4 (cross-cutting).

### Rastreabilidade regras → features (o PRD cita R01–R13 nos critérios)

- R01 → F2 · R02 → F2, F5 · R03 → F2, F3 · R04 → F2, F1 · R05 → F3, F7
- R06 → F3, F5 · R07 → F3, F2, F5 · R08 → F3, F4 · R09 → F3, F1
- R10 → F6, F2, F3 · R11 → F7, F3, F4 · R12 → F8, F3, F6 · R13 → F1, F2

### Critérios cross-feature (pelo menos um por dependência do grafo)

- F2↔F3: reduzir lotação abaixo das vagas ocupadas é rejeitado (R03).
- F3↔F4: decisão do gateway muda o status do ingresso dentro do atraso da regra (R08).
- F2↔F5: evento publicado e não cancelado aparece na API; rascunho/cancelado não (R02).
- F3↔F5: compra pela API ocupa vaga e conta no painel igual à vitrine (R06/R12).
- F6↔F3: check-in reflete o status confirmado e o flag checkedIn (R10).
- F7↔F3: cancelamento transiciona confirmed→refunded e pending→cancelled (R11).
- F7↔F4: resposta tardia do gateway não muda status após cancelamento (R11).
- F8↔F3/F6: números do painel batem com o estado dos ingressos (R12).
- F1↔F2: organizador só vê/opera os próprios eventos (R13).

---

## 3. Passo a passo (execução)

### Fase 0 — Setup do repositório

- [x] Inicializar git, `.gitignore`, primeira estrutura de pastas e commit inicial.
- [x] Definir stack e registrar as **Decisões** (seção 0 acima) — alimenta o README.
- [x] Criar `docker-compose.yml` (db, api, web, gateway) e `Makefile` (`up`, `down`, `gates`, `seed`).
- [x] Criar `AGENTS.md` na raiz (comandos + regras + mapa) e `CLAUDE.md` apontando para ele.

### Fase 1 — PRD (`docs/PRD.md`)

- [x] Escrever PRD com **8 features** (ID, provides, consumes), grafo de dependências e waves (W1 e W4 paralelas).
- [x] Critérios de aceite por feature + **cross-feature** para cada dependência.
- [x] Citar cada regra **R01–R13** em pelo menos um critério.
- [x] Seção **fora de escopo**.

### Fase 2 — Harness mínimo

- [x] `make up` sobe tudo a partir de clone limpo, aplica migrations e carrega seed, sem nenhum passo extra.
- [x] Seed **idempotente**: cria organizador A, organizador B e participante; roda de novo sem erro.
- [x] `make down` derruba tudo (nenhuma porta do produto responde, nenhum container do projeto fica).
- [x] `make gates` roda testes automatizados (unit + integração) e passa na main.
- [x] Modo padrão usa gateway simulado, sem chave real.
- [x] Credenciais e chave de parceiro documentadas no README.

### Fase 3 — Wave 1 (F1 + F4) em paralelo

- [x] F1: spec, plan, contract (auth/sessão, conta participante, escopo organizador).
- [x] F4: spec, plan, contract (gateway simulado + callback, regras do cartão, atraso configurável).
- [x] Implementar F1 e F4 em **branches/worktrees separados, simultaneamente**.
- [x] Avaliar F1 e F4 por agentes **separados** dos implementadores (contexto vazio), gerando `report.md`.
- [x] Corrigir reprovações, reavaliar até aprovar; abrir PRs e integrar à main.
- [x] Provar paralelismo: 1º commit de cada PR anterior ao último commit do outro.

### Fase 4 — Wave 2 (F2 Eventos)

- [x] spec, plan, contract (CRUD, rascunho/publicar/cancelar, validações R01–R03, página de gestão R04).
- [x] Implementar em branch, avaliar por agente separado, corrigir, PR, merge.

### Fase 5 — Wave 3 (F3 Ingressos e Compras)

- [x] spec, plan, contract (compra, vaga, pending/confirmed/declined, código único, "Meus ingressos", **R07 concorrência**).
- [x] Implementar em branch, avaliar por agente separado (inclui teste de 30 compras simultâneas → 5×202/25×409), corrigir, PR, merge.

### Fase 6 — Wave 4 (F5 + F6 + F8) em paralelo

- [x] F5: spec, plan, contract (contrato fixo de 3 rotas, 401/422/404/409, X-Api-Key).
- [x] F6: spec, plan, contract (ordem exata das mensagens de R10).
- [x] F8: spec, plan, contract (números do painel de R12).
- [x] Implementar as três em paralelo (branches/worktrees), avaliar cada uma por agente separado, corrigir, PRs, merge.

### Fase 7 — Wave 5 (F7 Cancelamento)

- [x] spec, plan, contract (cancelar evento publicado, irreversível, transições R11, ignorar resposta tardia do gateway).
- [x] Implementar em branch, avaliar por agente separado, corrigir, PR, merge.

### Fase 8 — Estado, relatórios e README

- [x] `docs/state.json`: todas as features `concluídas`, com caminho do relatório mais recente; todos os caminhos existem.
- [x] Verificar que **nenhum relatório** foi alterado após o commit que o criou (`git log --format="%h %ad" -- caminho`).
- [x] README completo: como rodar, endereços, credenciais, mapa dos artefatos, decisões, links dos PRs da wave paralela.

### Fase 9 — Validação final (Fluxo do avaliador)

- [x] Rodar o **fluxo completo (passos 1–17) contra a main, a partir de clone limpo**.
- [x] Repetir a rajada de concorrência do passo 15 em eventos novos (várias vezes) antes de confiar.
- [x] `make gates` passa; `make down`; `make up` de novo sem erro e com seed ok.
- [x] Conferir artefatos contra os critérios de **Especificação**, **Avaliação e estado** e **Paralelismo e entrega**.
- [x] Publicar repositório **público** no GitHub com tudo na `main`.

---

## 4. Riscos e pontos de atenção

- **R07 concorrência**: usar `SELECT ... FOR UPDATE` + transação; provar com teste de rajada, não com execução única.
- **R11 vs gateway tardio**: o callback precisa revalidar estado do ingresso/evento antes de aplicar qualquer mudança.
- **Relatórios imutáveis**: nunca editar `report.md` pós-commit; reprovação gera relatório novo.
- **Handoff**: implementador e avaliador sempre em contextos/sessões separados.
- **Regra de ouro**: features sozinhas passam; a cobrança é o fluxo inteiro contra a main.
