# F8 — Painel — Contrato

> Acordo entre implementador e avaliador. O avaliador exercita os itens abaixo contra o produto subido (`make up`) e os testes automatizados (`make gates`), e registra o veredito com evidência em `features/F8-dashboard/reports/*.md` (nunca editado pós-commit).

## 1. Pré-requisitos de ambiente

1. Docker (Compose) e Node.js LTS disponíveis.
2. Repositório no branch `feat/f8-dashboard` (ou `main` após integração), com o harness da raiz.
3. `make up` sobe db/api/web/gateway. Endereços: `$WEB=http://localhost:3000`, `$API=http://localhost:3001`.
4. Credenciais da seed: organizador A `org-a@catraca.test` / `senha-org-a`; chave de parceiro `catraca_partner_key_dev_123456`.
5. Itens automatizados: `make gates` (banco `catraca_test`).

Convenção: `FUTURE=$(node -e 'console.log(new Date(Date.now()+30*864e5).toISOString())')`.

## 2. Itens verificáveis

### F8-1 — Gates automatizados

```sh
make gates
```

Esperado: `exit 0`. A suíte `apps/api/test/dashboard.test.ts` cobre: confirmados incluem os que já passaram pelo check-in; pendentes; check-ins = confirmed + checked_in; vagas disponíveis conforme R05 (e zero em cancelado); receita = soma de `price_cents` dos confirmados (preço vigente por compra); estornados = refunded.

### F8-2 — Números batem com o estado dos ingressos (R12, F8←F3)

Pré: organizador A cria e publica `E` (lotação 3, R$ 100,00), depois ajusta o preço para R$ 150,00 e a lotação para 3 (aceito). Prepara, via vitrine/API:

- 3 ingressos `confirmed` (ex.: `0001`), sendo que um deles já passou pelo check-in;
- 1 ingresso `refunded` (inserido direto ou via cancelamento de F7);
- 0 `pending`.

```sh
curl -s -b /tmp/catraca-f8-orga.jar $API/organizer/events/$E/dashboard
```

Esperado: `HTTP 200` e `dashboard` com `confirmed:3`, `pending:0`, `checkedIn:1`, `availableSeats:0`, `revenueCents` igual à soma dos preços de cada compra confirmada (R$ 100+100+150 = 35000, ou conforme as compras feitas — **preço vigente no momento de cada compra**), `refunded:1`.

### F8-3 — Receita usa o preço vigente por compra (R03, R12; F8←F2)

Pré: `E` com preço R$ 100,00; comprar 1 ingresso (confirmado); mudar o preço para R$ 150,00; comprar mais 1 ingresso (confirmado).

```sh
curl -s -b /tmp/catraca-f8-orga.jar $API/organizer/events/$E/dashboard
```

Esperado: `revenueCents = 10000 + 15000 = 25000` (o primeiro ingresso guardou 10000; o segundo, 15000). Mudar o preço depois **não** altera a receita dos ingressos já confirmados.

### F8-4 — Vagas disponíveis conforme R05, inclusive zero em cancelado (R05)

```sh
# evento publicado lotação 2, com 1 confirmed + 1 pending → availableSeats 0
curl -s -b /tmp/catraca-f8-orga.jar $API/organizer/events/$E/dashboard
# → availableSeats:0

# cancela o evento
curl -s -b /tmp/catraca-f8-orga.jar -X POST $API/organizer/events/$E/cancel >/dev/null
curl -s -b /tmp/catraca-f8-orga.jar $API/organizer/events/$E/dashboard
```

Esperado: antes do cancelamento, `availableSeats` = `lotação − (confirmed + pending)`; após cancelar, `availableSeats:0` (R05) — e o painel continua acessível ao organizador.

### F8-5 — Escopo de organizador (R13)

```sh
# organizador B tenta ver o painel de E (evento de A)
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f8-orgb.jar $API/organizer/events/$E/dashboard
# participante tenta
curl -s -o /dev/null -w '%{http_code}\n' -b /tmp/catraca-f8-part.jar $API/organizer/events/$E/dashboard
# visitante
curl -s -o /dev/null -w '%{http_code}\n' $API/organizer/events/$E/dashboard
```

Esperado: `403`, `403`, `401`.

## 3. Mapeamento critérios PRD F8 → itens

| Critério PRD F8 | Item(ns) |
|-----------------|----------|
| Confirmados = `confirmed`, inclusive os que já passaram pelo check-in | F8-2, F8-1 |
| Pendentes = `pending` | F8-2, F8-1 |
| Check-ins = `confirmed` que já passaram pelo check-in | F8-2, F8-1 |
| Vagas disponíveis = conforme R05 | F8-4, F8-1 |
| Receita = soma do valor pago pelos `confirmed`, com o preço vigente no momento de cada compra | F8-3, F8-2, F8-1 |
| Estornados = `refunded` | F8-2, F8-1 |

Critérios cross-feature cobertos neste contrato:

- **F8 ← F2** (usa lotação/estado do evento; "Vagas disponíveis" conforme R05 e "Receita" com o preço vigente — R03/R12) → F8-3 (preço vigente), F8-4 (R05/cancelado).
- **F8 ← F3** (números batem com o estado dos ingressos) → F8-2.
- **F8 ← F6** ("Check-ins" conta confirmados que já passaram pelo check-in) → F8-2 (`checkedIn:1` com 1 dos confirmados já checado), F8-1.

## 4. O que é de F8 vs. o que F6/F7 fornecem

- **F8 garante aqui:** a agregação das seis métricas e a exposição via rota + painel na página de gestão.
- **F6 fornece:** o flag `checked_in` que F8 conta como "Check-ins".
- **F7 fornece:** a transição `confirmed → refunded` (Estornados) e o estado `cancelled` do evento (Vagas disponíveis = 0).
