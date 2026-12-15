SHELL := /bin/bash
# Usa `docker compose` quando o plugin existe; cai para o `docker-compose` standalone.
COMPOSE := $(shell docker compose version >/dev/null 2>&1 && echo "docker compose" || echo "docker-compose")

.PHONY: up down gates seed migrate test logs

## Sobe tudo (build, banco, api, web, gateway), aplica migrations e carrega a seed.
up:
	$(COMPOSE) up --build -d
	@./scripts/wait-for-api.sh
	$(MAKE) seed

## Derruba tudo que a subida iniciou (containers, rede e volumes).
down:
	$(COMPOSE) down -v --remove-orphans

## Roda os gates do projeto (testes automatizados) em ambiente isolado.
gates:
	$(COMPOSE) -f docker-compose.test.yml up --build --abort-on-container-exit --exit-code-from test-runner
	$(COMPOSE) -f docker-compose.test.yml down -v --remove-orphans

## Recarrega a seed (idempotente): 2 organizadores + 1 participante.
seed:
	$(COMPOSE) exec -T api node scripts/seed.js

logs:
	$(COMPOSE) logs -f
