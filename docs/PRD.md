# PRD — Catraca

> Documento de requisitos do produto. Deriva do brief da fundadora (`specific.md`) e da divisão em features do plano (`PLANO.md`).
> Regras de negócio R01–R13 são citadas por identificador nos critérios de aceite.

## 1. Resumo e problema

A Catraca vende ingressos para eventos pequenos (shows em bar, workshops, meetups). A fundadora descreveu o produto em uma página e o time decidiu construir o MVP em modo agente.

A primeira tentativa falhou exatamente na integração: cada feature saiu redonda sozinha (a compra funcionava, o check-in funcionava, o cancelamento funcionava), mas juntas não — evento cancelado continuava deixando gente entrar, o painel somava estorno como receita e, num pico de vendas, um show de 100 lugares vendeu 112 ingressos.

Este PRD existe para tornar essas integrações explícitas e verificáveis: cada feature declara o que **provê** e o que **consome**, o grafo de dependências define as ondas de entrega, e cada aresta do grafo tem ao menos um **critério cross-feature** que comprova que o que uma feature provê chega e funciona na que consome.

## 2. Quem usa

| Persona | Descrição |
|---------|-----------|
| **Visitante** | Sem login, vê a vitrine de eventos. |
| **Participante** | Cria a própria conta (nome, e-mail e senha), entra, sai, compra ingressos e vê os próprios ingressos. |
| **Organizador** | Não se cadastra pelo produto; as contas vêm da seed. Cria e opera os próprios eventos. |
| **Parceiro** | Sistema externo que vende ingressos pela API de parceiros, autenticado por uma chave. |

## 3. Conceitos transversais

### 3.1 Status do ingresso

Na interface aparece o rótulo; na API, o valor. Ter passado pelo check-in **não** é um status — é uma informação à parte (campo `checkedIn` na API).

| Status | Valor (API) | Quando se aplica |
|--------|-------------|------------------|
| Pendente | `pending` | Compra criada, aguardando a resposta do gateway. |
| Confirmado | `confirmed` | O gateway aprovou. |
| Recusado | `declined` | O gateway recusou. |
| Cancelado | `cancelled` | Estava pendente quando o evento foi cancelado. |
| Estornado | `refunded` | Estava confirmado quando o evento foi cancelado. |

### 3.2 Vagas

- **Vagas ocupadas** = ingressos `pending` + `confirmed` (R05).
- **Vagas disponíveis** = lotação − vagas ocupadas (R05).
- Em evento **cancelado**, vagas disponíveis são **zero** (R05).

## 4. Regras de negócio (referência)

### Eventos

- **R01.** Um evento tem nome, data e hora de início, local, lotação (inteiro, mínimo 1) e preço (em reais, maior que zero). A data de início precisa estar no futuro, ao criar e ao editar.
- **R02.** Todo evento nasce como rascunho. Só evento publicado e não cancelado aparece na vitrine e na listagem da API de parceiros e aceita compras.
- **R03.** A lotação nunca pode ficar menor que as vagas ocupadas (R05). Mudança de preço vale só para as compras feitas depois dela.
- **R04.** Cada evento tem uma página de gestão com endereço (URL) próprio, onde o organizador edita, publica, cancela, faz o check-in e vê o painel.

### Vagas e compra

- **R05.** Vagas ocupadas são os ingressos pendentes mais os confirmados. Vagas disponíveis são a lotação menos as vagas ocupadas; em evento cancelado, são zero.
- **R06.** Cada compra é de um ingresso, feita pelo participante na vitrine ou pelo parceiro na API. A compra nasce pendente, já ocupa vaga e é respondida sem esperar o gateway.
- **R07.** Sem vaga disponível, a compra é recusada: a vitrine exibe "Ingressos esgotados" (no lugar da compra ou como resposta à tentativa) e a API responde `sold_out`. As vagas ocupadas nunca passam da lotação, nem com compras simultâneas.
- **R08.** Quando o gateway aprova, o ingresso fica confirmado. Quando recusa, fica recusado e a vaga é liberada.
- **R09.** Cada ingresso tem um código único, usado no check-in. Em "Meus ingressos", o participante vê o evento, o status e o código de cada ingresso que comprou.

### Check-in

- **R10.** Na página de gestão do evento, o organizador informa o código de um ingresso. A primeira situação verdadeira da lista abaixo, seguindo a ordem, define a mensagem exibida. Em evento cancelado, a mensagem "Evento cancelado" pode aparecer no lugar do campo de check-in; se o campo continuar disponível, vale a lista.
  1. O código não existe ou é de outro evento: **"Ingresso inválido para este evento"**
  2. O evento está cancelado: **"Evento cancelado"**
  3. O ingresso não está confirmado: **"Ingresso não confirmado"**
  4. O ingresso já passou pelo check-in: **"Ingresso já utilizado"**
  5. Nenhuma das anteriores: **"Entrada liberada"**

### Cancelamento

- **R11.** O organizador pode cancelar um evento publicado, e o cancelamento é irreversível: o evento sai da vitrine e da API, não vende mais e não pode ser editado nem republicado. Em até 10 segundos, os ingressos confirmados passam a estornados e os pendentes a cancelados. Resposta do gateway que chegue depois não muda o status de nenhum deles.

### Painel

- **R12.** A página de gestão mostra o painel do evento, contando as vendas da vitrine e da API com as definições abaixo:
  - **Confirmados**: ingressos confirmados, inclusive os que já passaram pelo check-in.
  - **Pendentes**: ingressos pendentes.
  - **Check-ins**: ingressos confirmados que já passaram pelo check-in.
  - **Vagas disponíveis**: conforme R05.
  - **Receita**: soma do valor pago pelos ingressos confirmados, com o preço vigente no momento de cada compra.
  - **Estornados**: ingressos estornados.

### Acesso

- **R13.** Na área de organizador, cada organizador só vê e opera os próprios eventos, inclusive quando acessa diretamente o endereço da página de gestão de um evento de outro organizador. Participante e visitante não acessam a área de organizador.

## 5. Features

Cada feature declara o que **provê** (a capacidade que expõe às demais) e o que **consome** (o que espera de outras features).

### F1 — Contas e Acesso

- **Provê**: `identity` (sessão e conta de participante), `authorization` (escopo de organizador).
- **Consome**: —.

**Critérios de aceite**

- Visitante, sem login, vê a vitrine de eventos.
- Participante cria a própria conta (nome, e-mail e senha), entra e sai.
- Organizador não se cadastra pelo produto; as contas de organizador vêm da seed.
- Participante e visitante não acessam a área de organizador (**R13**).
- `authorization` escopa cada organizador aos próprios eventos (**R13**).

### F2 — Eventos

- **Provê**: `events` (modelo e ciclo de vida: rascunho → publicado → cancelado).
- **Consome**: `identity`, `authorization` (F1).

**Critérios de aceite**

- Evento tem nome, data e hora de início, local, lotação (inteiro, mínimo 1) e preço (maior que zero); a data de início é rejeitada se estiver no passado, na criação e na edição (**R01**).
- Evento nasce rascunho; só evento publicado e não cancelado aparece na vitrine e na listagem da API e aceita compras (**R02**).
- A lotação nunca fica menor que as vagas ocupadas; mudança de preço vale só para as compras feitas depois dela (**R03**).
- Cada evento tem página de gestão com URL própria, onde o organizador edita, publica, cancela, faz o check-in e vê o painel (**R04**).
- Organizador só vê e opera os próprios eventos, inclusive por URL direta (**R13**).

### F3 — Ingressos e Compras

- **Provê**: `tickets` (ciclo `pending → confirmed/declined/refunded/cancelled`, código único, ocupação de vaga).
- **Consome**: `events` (F2), `identity` (F1), `payments` (F4).

**Critérios de aceite**

- Vagas ocupadas = pendentes + confirmados; vagas disponíveis = lotação − ocupadas; em evento cancelado, zero (**R05**).
- Cada compra é de um ingresso, na vitrine ou pela API; nasce pendente, já ocupa vaga e é respondida sem esperar o gateway (**R06**).
- Sem vaga disponível, a compra é recusada (vitrine "Ingressos esgotados"; API `sold_out`); as vagas ocupadas nunca passam da lotação, nem com compras simultâneas (**R07**).
- Gateway aprova → `confirmed`; recusa → `declined` e vaga liberada (**R08**).
- Cada ingresso tem código único; "Meus ingressos" mostra evento, status e código de cada ingresso do participante (**R09**).

### F4 — Gateway Simulado

- **Provê**: `payments` (decisão assíncrona por final do cartão).
- **Consome**: —.

**Critérios de aceite**

- A decisão segue o final do cartão: `0001` aprovado (resposta entre 2 e 5 s); `0002` recusado (2–5 s); `0003` aprovado (30–40 s); `0004` recusado (30–40 s); qualquer outro final, recusado (2–5 s) (**R08**).
- Cartão fora de 16 dígitos rejeita a compra antes de criar o ingresso.
- A resposta é assíncrona via callback; o `api` aplica `confirmed`/`declined` (**R06**, **R08**).

### F5 — API de Parceiros

- **Provê**: `partner-api` (contrato fixo HTTP).
- **Consome**: `events` (F2), `tickets` (F3).

**Critérios de aceite**

- As três rotas seguem o contrato fixo (campos, status HTTP e códigos de erro); toda rota exige o cabeçalho `X-Api-Key` — sem ele ou com chave inválida, responde `401` com `{"error":"unauthorized"}`.
- `GET /api/partner/events` lista apenas eventos publicados e não cancelados, com `availableSeats` igual às vagas disponíveis de R05 (**R02**).
- `POST /api/partner/events/{eventId}/purchases` responde `202` com `pending`; os erros são verificados nesta ordem: corpo inválido → `422` `{"error":"invalid_request"}`; evento inexistente/rascunho/cancelado → `404` `{"error":"event_not_available"}`; falta de vaga → `409` `{"error":"sold_out"}` (**R06**, **R07**).
- `GET /api/partner/tickets/{ticketId}` consulta ingresso de qualquer canal, com `status` e `checkedIn`; inexistente → `404` `{"error":"ticket_not_found"}`.
- Compras pela API não ficam vinculadas a contas de participante, mas valem para lotação, painel, check-in e cancelamento exatamente como as da vitrine (**R06**, **R12**).

### F6 — Check-in

- **Provê**: `check-in` (validação de código na ordem de R10).
- **Consome**: `events` (F2), `tickets` (F3).

**Critérios de aceite**

- A mensagem segue a ordem exata de R10: código inexistente/de outro evento → "Ingresso inválido para este evento"; evento cancelado → "Evento cancelado"; ingresso não confirmado → "Ingresso não confirmado"; já passou pelo check-in → "Ingresso já utilizado"; nenhuma das anteriores → "Entrada liberada" (**R10**).
- Em evento cancelado, a mensagem "Evento cancelado" pode aparecer no lugar do campo de check-in (**R10**).
- O check-in não é um status: é o flag `checkedIn`, à parte do status do ingresso.

### F7 — Cancelamento

- **Provê**: `cancellation` (cancela evento, transiciona ingressos, irreversível).
- **Consome**: `events` (F2), `tickets` (F3), `payments` (F4).

**Critérios de aceite**

- Organizador cancela evento publicado; o cancelamento é irreversível: o evento sai da vitrine e da API, não vende mais e não pode ser editado nem republicado (**R11**).
- Em até 10 segundos, ingressos `confirmed` passam a `refunded` e `pending` a `cancelled` (**R11**).
- Resposta do gateway que chegue depois não muda o status de nenhum ingresso (**R11**).
- Vagas disponíveis de evento cancelado são zero (**R05**).

### F8 — Painel

- **Provê**: `dashboard` (métricas do evento).
- **Consome**: `events` (F2), `tickets` (F3), `check-in` (F6).

**Critérios de aceite**

- Confirmados = ingressos `confirmed`, inclusive os que já passaram pelo check-in (**R12**).
- Pendentes = ingressos `pending` (**R12**).
- Check-ins = ingressos `confirmed` que já passaram pelo check-in (**R12**).
- Vagas disponíveis = conforme R05 (**R12**).
- Receita = soma do valor pago pelos ingressos `confirmed`, com o preço vigente no momento de cada compra (**R12**).
- Estornados = ingressos `refunded` (**R12**).

## 6. Grafo de dependências

Cada aresta corresponde a uma dependência direta declarada em `consome`.

```mermaid
flowchart LR
    F1 --> F2
    F1 --> F3
    F2 --> F3
    F2 --> F5
    F2 --> F6
    F2 --> F7
    F2 --> F8
    F3 --> F5
    F3 --> F6
    F3 --> F7
    F3 --> F8
    F4 --> F3
    F4 --> F7
    F6 --> F8
```

Fluxo essencial (para leitura das waves):

```
F1 ──► F2 ──► F3 ──► F5 (API de parceiros)
                 ├──► F6 (check-in) ──► F8 (painel)
                 └──► F7 (cancelamento)
F4 ──► F3
F4 ──► F7
```

## 7. Waves

| Wave | Features | Observação |
|------|----------|------------|
| Wave 1 | **F1 + F4** | PARALELA — sem dependências, rodam em branches separadas ao mesmo tempo. |
| Wave 2 | F2 | Depende de F1. |
| Wave 3 | F3 | Depende de F2 e F4. |
| Wave 4 | **F5 + F6 + F8** | PARALELA — dependem de F2/F3, rodam em paralelo. |
| Wave 5 | F7 | Depende de F2, F3 e F4 (cross-cutting). |

## 8. Critérios cross-feature

Um por dependência direta do grafo. Cada critério comprova que o que a feature provê chega e funciona na feature que consome.

| Aresta | Critério cross-feature |
|--------|------------------------|
| F2 ← F1 | Organizador autenticado só vê e opera os próprios eventos, inclusive por URL direta da página de gestão (**R13**). |
| F3 ← F1 | A compra na vitrine fica vinculada ao participante autenticado e aparece em "Meus ingressos" daquele participante, com evento, status e código; um participante não vê ingressos de outro (**R09**). |
| F3 ← F2 | Reduzir a lotação abaixo das vagas ocupadas é rejeitado (**R03**); compra só existe para evento publicado e não cancelado (**R02**). |
| F3 ← F4 | A decisão do gateway muda o status do ingresso (`pending → confirmed/declined`) dentro do atraso da regra do cartão; a recusa libera a vaga (**R08**). |
| F5 ← F2 | A listagem da API expõe apenas eventos publicados e não cancelados, com `availableSeats` igual às vagas disponíveis de R05; rascunho e cancelado não aparecem (**R02**). |
| F5 ← F3 | Compra pela API ocupa vaga e conta na lotação e no painel exatamente como a da vitrine (**R06**, **R12**). |
| F6 ← F2 | O check-in usa o ciclo de vida do evento: em evento cancelado, a mensagem é "Evento cancelado" (**R10**). |
| F6 ← F3 | O check-in reflete o status do ingresso e o flag `checkedIn`: confirmado e não usado → "Entrada liberada"; não confirmado → "Ingresso não confirmado"; já usado → "Ingresso já utilizado" (**R10**). |
| F7 ← F2 | O cancelamento se aplica a evento publicado e é irreversível: sai da vitrine/API, não vende mais e não pode ser editado nem republicado (**R11**). |
| F7 ← F3 | Cancelamento transiciona `confirmed → refunded` e `pending → cancelled` em até 10 segundos (**R11**). |
| F7 ← F4 | Resposta tardia do gateway não muda o status de nenhum ingresso após o cancelamento (**R11**). |
| F8 ← F2 | O painel usa a lotação e o estado do evento: "Vagas disponíveis" conforme R05 (zero em evento cancelado) e "Receita" com o preço vigente no momento de cada compra (**R03**, **R12**). |
| F8 ← F3 | Os números do painel (Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados) batem com o estado dos ingressos do evento (**R12**). |
| F8 ← F6 | O número de "Check-ins" conta ingressos confirmados que já passaram pelo check-in (**R12**). |

## 9. Rastreabilidade R01–R13

Cada regra é citada em pelo menos um critério (da feature e/ou cross-feature).

| Regra | Features | Critério(s) |
|-------|----------|-------------|
| R01 | F2 | campos e data de início no futuro |
| R02 | F2, F5 | rascunho/publicado/cancelado na vitrine e API |
| R03 | F2, F8 | lotação ≥ vagas ocupadas; preço vigente por compra |
| R04 | F2 | página de gestão com URL própria |
| R05 | F3, F7, F8 | ocupadas/disponíveis; zero em cancelado |
| R06 | F3, F4, F5 | compra única, nasce pendente, ocupa vaga, responde sem gateway |
| R07 | F3, F5 | sem vaga → recusa; nunca ultrapassa a lotação |
| R08 | F3, F4 | aprova → confirmed; recusa → declined e libera vaga |
| R09 | F3, F1 | código único; "Meus ingressos" |
| R10 | F6 | ordem exata das mensagens de check-in |
| R11 | F7, F3, F4 | cancelamento irreversível, transições, resposta tardia ignorada |
| R12 | F8, F3, F6 | números do painel |
| R13 | F1, F2 | organizador só opera os próprios eventos; acesso restrito |

## 10. Fora de escopo

- Deploy e qualquer ambiente além do local.
- Gateway de pagamento real, e-mail e notificações.
- App mobile e qualidade visual: nenhum critério avalia design.
- Cadastro de organizador pelo produto.
- Mais de um ingresso por compra, mapa de assentos, cancelamento ou transferência de ingresso pelo participante.
- Atualização em tempo real: recarregar a página para ver o status novo basta.
- Fuso horário: usar o que preferir; o fluxo só usa datas com pelo menos um dia de folga.
