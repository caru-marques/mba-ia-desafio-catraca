#!/usr/bin/env bash
set -euo pipefail

# Aguarda a API responder em /health (até ~90s).
for i in $(seq 1 60); do
  if curl -sf http://localhost:3001/health >/dev/null 2>&1; then
    exit 0
  fi
  sleep 1.5
done

echo "API não ficou pronta a tempo." >&2
exit 1
