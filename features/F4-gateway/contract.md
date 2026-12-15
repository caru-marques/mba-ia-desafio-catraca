# F4 — Gateway Simulado — Contrato

> Acordo entre implementador e avaliador. O avaliador exercita os itens abaixo e registra o veredito com evidência em `features/F4-gateway/reports/*.md` (nunca editado pós-commit).

## 1. Pré-requisitos de ambiente

- Docker e Node.js 20 LTS disponíveis (Linux/macOS).
- Repositório no branch `feat/f4-gateway` (ou `main` após integração), com o harness da raiz.
- **Gates (automático)**: `make gates` sobe `db-test`, `gateway-test` (`GATEWAY_DELAY_MODE=fast`) e `test-runner`, roda `migrate` + `vitest`, e derruba tudo.
- **Modo normal (manual)**: `make up` deixa o produto de pé com o gateway em `GATEWAY_DELAY_MODE=normal`; gateway em `http://localhost:3002`, api em `http://localhost:3001`.
- Variáveis relevantes já vêm dos compose files; nada além dos comandos documentados é necessário.

## 2. Itens verificáveis

### Item F4-1 — Tabela de decisão (automático, gates)

**Comando:** `make gates`

**Efeito observável / saída esperada:** os testes de `apps/api/test/gateway.integration.test.ts` passam. Para cada cartão `400000000000XXXX`, a resposta `202` de `POST /charge` tem `accepted: true` e `approved` conforme a tabela:

| Final | `approved` | `delayMs` (fast) |
|-------|-----------|------------------|
| `0001` | `true` | `10` |
| `0002` | `false` | `10` |
| `0003` | `true` | `20` |
| `0004` | `false` | `20` |
| outro (`9999`) | `false` | `10` |

E o callback devolve o mesmo `approved` (entrega assíncrona, ver §F4-4).

### Item F4-2 — Janelas de atraso (manual, modo normal)

**Pré-condição:** `make up` (gateway em `normal`).

**Comando (exemplo para `0001`):**

```bash
curl -s -X POST http://localhost:3002/charge \
  -H 'Content-Type: application/json' \
  -d '{"ticketId":"tkt_man_1","cardNumber":"4000000000000001","callbackUrl":"http://api:3001/internal/gateway/callback"}'
```

> **Nota sobre `callbackUrl`:** o gateway roda em container; `localhost` ali aponta para o próprio gateway. Use o nome de serviço do compose `http://api:3001` (a api) para o callback ser alcançável a partir do gateway. Para só observar o `202`/`delayMs`, o valor de `callbackUrl` é irrelevante, desde que presente.

**Efeito observável / saída esperada:** `HTTP 202` com `accepted:true` e `delayMs` dentro da janela da regra:

| Final | `approved` | `delayMs` esperado |
|-------|-----------|--------------------|
| `0001` | `true` | `2000 ≤ delayMs < 5000` |
| `0002` | `false` | `2000 ≤ delayMs < 5000` |
| `0003` | `true` | `30000 ≤ delayMs < 40000` |
| `0004` | `false` | `30000 ≤ delayMs < 40000` |
| outro | `false` | `2000 ≤ delayMs < 5000` |

Repetir para os demais finais. (O `delayMs` do `202` e o atraso efetivo do callback são ambas extrações na mesma janela — ver spec §6.)

### Item F4-3 — Entrega do callback dentro da janela (manual, modo normal)

**Pré-condição:** `make up`.

**Comando:** o mesmo `POST /charge` do item F4-2 com `callbackUrl` apontando para a api no nome de serviço do compose (`http://api:3001/internal/gateway/callback`).

**Efeito observável / saída esperada:** o gateway entrega `POST {ticketId, approved}` no callback **dentro da janela** (2–5 s para `0001`/`0002`/outro; 30–40 s para `0003`/`0004`). Evidência: os logs do gateway (`docker compose logs gateway`) mostram `[gateway] callback tkt_man_1 approved=true -> 200`, com o carimbo de tempo dentro da janela medida a partir da chamada.

### Item F4-4 — Callback é recebido e encaminhado pelo `api` (automático, gates)

**Comando:** `make gates` (testes `gateway.integration.test.ts` e `payments.test.ts`).

**Efeito observável / saída esperada:** a rota `POST /internal/gateway/callback` recebe `{ticketId, approved}` e o encaminha ao seam; em `fast`, `getRecordedDecision(ticketId).approved` fica igual ao `approved` do cartão. Payload inválido (sem `ticketId` string, ou `approved` não booleano) responde `400 { error: "invalid_request" }`; payload válido responde `200 { received:true, ticketId, approved, receivedAt }`.

### Item F4-5 — Cartão fora de 16 dígitos é rejeitado antes de criar o ingresso (automático, gates)

**Comando:** `make gates` (testes `payments.test.ts` e `ids.test.ts`).

**Efeito observável / saída esperada:** `initiateCharge(ticketId, '123')` lança `InvalidCardNumberError` e **não** chama o gateway (nenhuma `fetch`). `isValidCardNumber` rejeita entradas de tamanho ≠ 16 e não numéricas, e aceita 16 dígitos. O seam de F4 garante que a rejeição acontece **antes** de qualquer chamada externa; a aplicação disso no fluxo de compra (antes de criar o ingresso) é finalizada por F3, que consome o mesmo helper.

### Item F4-6 — Seam para F3 aplicar `confirmed`/`declined` (inspeção de contrato)

**Comando:** leitura de `apps/api/src/lib/payments.ts` e `apps/api/src/routes/payments.ts`.

**Efeito observável / saída esperada:** existe `setGatewayDecisionApplier(fn)` (F3 registra a transição `pending → confirmed/declined`) e `handleGatewayDecision(ticketId, approved)` (invocada pela rota de callback). O aplicador padrão grava em memória sem tocar o banco — documentado como responsabilidade de F3 finalizar a transição real.

## 3. Mapeamento critério do PRD → item

| Critério do PRD (F4) | Item(ens) que o verifica |
|-----------------------|--------------------------|
| A decisão segue o final do cartão: `0001` aprovado / `0002` recusado / `0003` aprovado / `0004` recusado / outro recusado (**R08**) | F4-1 (aprovação por final), F4-2 (idem em modo normal) |
| Atrasos: 2–5 s (`0001`/`0002`/outro) e 30–40 s (`0003`/`0004`) | F4-2 (janela do `delayMs`), F4-3 (entrega do callback dentro da janela) |
| Cartão fora de 16 dígitos rejeita a compra antes de criar o ingresso | F4-5 |
| Resposta assíncrona via callback; o `api` aplica `confirmed`/`declined` (**R06**, **R08**) | F4-3 (entrega via callback), F4-4 (recebimento/encaminhamento no `api`), F4-6 (seam para aplicar o status) |

## 4. O que é de F4 vs. o que F3/F7 finalizam

- **F4 garante aqui:** tabela de decisão, janelas de atraso, entrega do callback, validação de 16 dígitos no cliente `payments`, e o seam (`setGatewayDecisionApplier`) + rota de callback no `api`.
- **F3 finaliza:** criar o ingresso, chamar `initiateCharge`, e registrar o applier que escreve `confirmed`/`declined` no banco (a transição real de status).
- **F7 finaliza:** no applier, revalidar o estado do ingresso/evento para ignorar resposta tardia após cancelamento (R11).
