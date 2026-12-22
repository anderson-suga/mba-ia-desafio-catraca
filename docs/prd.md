# PRD — Catraca

## 1. Sumário do Produto

A **Catraca** vende ingressos para eventos pequenos — shows em bar, workshops, meetups. O MVP cobre o ciclo completo: o organizador cria e publica eventos, o participante compra ingressos na vitrine, o parceiro vende pela API, a portaria valida o check-in e o organizador acompanha o painel do evento, podendo cancelá-lo quando necessário.

### Perfis de acesso

| Perfil | Descrição |
|---|---|
| **Visitante** | Sem login. Vê a vitrine de eventos. |
| **Participante** | Cria a própria conta (nome, e-mail e senha), entra, sai, compra ingressos e vê os próprios ingressos. |
| **Organizador** | Não se cadastra pelo produto; as contas vêm da seed. Cria e opera os próprios eventos. |
| **Parceiro** | Sistema externo que vende ingressos pela API de parceiros, autenticado por uma chave. |

### Status do ingresso

Na interface aparece o rótulo; na API, o valor. Ter passado pelo check-in **não** é um status: é uma informação à parte (na API, o campo `checkedIn`).

| Rótulo (UI) | Valor (API) | Quando se aplica |
|---|---|---|
| pendente | `pending` | Compra criada, aguardando a resposta do gateway |
| confirmado | `confirmed` | O gateway aprovou |
| recusado | `declined` | O gateway recusou |
| cancelado | `cancelled` | Estava pendente quando o evento foi cancelado |
| estornado | `refunded` | Estava confirmado quando o evento foi cancelado |

O check-in é registrado no campo booleano `checkedIn` (`checked_in` no banco), separado do status.

---

## 2. Regras de Negócio (R01–R13)

### Eventos

- **R01.** Um evento tem nome, data e hora de início, local, lotação (inteiro, mínimo 1) e preço (em reais, maior que zero). A data de início precisa estar no futuro, ao criar e ao editar.
- **R02.** Todo evento nasce como rascunho. Só evento publicado e não cancelado aparece na vitrine e na listagem da API de parceiros e aceita compras.
- **R03.** A lotação nunca pode ficar menor que as vagas ocupadas (R05). Mudança de preço vale só para as compras feitas depois dela.
- **R04.** Cada evento tem uma página de gestão com endereço (URL) próprio, onde o organizador edita, publica, cancela, faz o check-in e vê o painel.

### Vagas e compra

- **R05.** Vagas ocupadas são os ingressos pendentes mais os confirmados. Vagas disponíveis são a lotação menos as vagas ocupadas; em evento cancelado, são zero.
- **R06.** Cada compra é de um ingresso, feita pelo participante na vitrine ou pelo parceiro na API. A compra nasce pendente, já ocupa vaga e é respondida sem esperar o gateway.
- **R07.** Sem vaga disponível, a compra é recusada: a vitrine exibe `Ingressos esgotados` (no lugar da compra ou como resposta à tentativa) e a API responde `sold_out`. As vagas ocupadas nunca passam da lotação, nem com compras simultâneas.
- **R08.** Quando o gateway aprova, o ingresso fica confirmado. Quando recusa, fica recusado e a vaga é liberada.
- **R09.** Cada ingresso tem um código único, usado no check-in. Em "Meus ingressos", o participante vê o evento, o status e o código de cada ingresso que comprou.

### Check-in

- **R10.** Na página de gestão do evento, o organizador informa o código de um ingresso. A primeira situação verdadeira da lista abaixo, seguindo a ordem, define a mensagem exibida. Em evento cancelado, a mensagem `Evento cancelado` pode aparecer no lugar do campo de check-in; se o campo continuar disponível, vale a lista.
  1. O código não existe ou é de outro evento: `Ingresso inválido para este evento`
  2. O evento está cancelado: `Evento cancelado`
  3. O ingresso não está confirmado: `Ingresso não confirmado`
  4. O ingresso já passou pelo check-in: `Ingresso já utilizado`
  5. Nenhuma das anteriores: `Entrada liberada`

### Cancelamento

- **R11.** O organizador pode cancelar um evento publicado, e o cancelamento é irreversível: o evento sai da vitrine e da API, não vende mais e não pode ser editado nem republicado. Em até 10 segundos, os ingressos confirmados passam a estornados e os pendentes a cancelados. Resposta do gateway que chegue depois não muda o status de nenhum deles.

### Painel

- **R12.** A página de gestão mostra o painel do evento, contando as vendas da vitrine e da API com as definições abaixo.
  - **Confirmados**: ingressos confirmados, inclusive os que já passaram pelo check-in
  - **Pendentes**: ingressos pendentes
  - **Check-ins**: ingressos confirmados que já passaram pelo check-in
  - **Vagas disponíveis**: conforme R05
  - **Receita**: soma do valor pago pelos ingressos confirmados, com o preço vigente no momento de cada compra
  - **Estornados**: ingressos estornados

### Acesso

- **R13.** Na área de organizador, cada organizador só vê e opera os próprios eventos, inclusive quando acessa diretamente o endereço da página de gestão de um evento de outro organizador. Participante e visitante não acessam a área de organizador.

> Observação sobre R07: garantir a lotação sob compras simultâneas não é trivial. A solução adotada deve provar, por teste de concorrência real, que as vagas ocupadas nunca passam da lotação.

---

## 3. Gateway de Pagamento Simulado

O pagamento passa por um gateway externo. No modo padrão do produto, que é o que o avaliador usa, o gateway é simulado e responde conforme o final do número do cartão:

| Final do cartão | Resultado | Tempo de resposta |
|---|---|---|
| `0001` | Aprovado | 2 a 5 segundos |
| `0002` | Recusado | 2 a 5 segundos |
| `0003` | Aprovado | 30 a 40 segundos |
| `0004` | Recusado | 30 a 40 segundos |
| Qualquer outro final | Recusado | 2 a 5 segundos |

O número do cartão tem **16 dígitos** (ex.: `4000000000000001`); fora disso, a compra é rejeitada **antes** de criar o ingresso.

O modo padrão usa o gateway simulado, sem nenhuma chave real. O atraso dos cartões lentos pode ser configurável no ambiente de testes, desde que o modo padrão siga a tabela acima.

---

## 4. Decomposição em Features (F01–F07)

A divisão separa fundação/identidade, gestão de eventos, núcleo transacional de compra/gateway e 4 capabilities independentes que podem ser entregues em paralelo na Wave 3.

| ID | Slug / Nome | Escopo principal | Regras |
|---|---|---|---|
| **F01** | `auth-rbac` — Autenticação e Controle de Acesso | Cadastro/login/logout de participante, login/logout de organizadores (seed), sessão opaca, proteção de área de organizador e isolamento de acesso. | R13 |
| **F02** | `events-management` — Gestão de Eventos | CRUD de rascunho/edição/publicação, validação de data futura, restrição de lotação vs ocupadas, página de gestão própria por URL, isolamento por organizador. | R01, R02, R03, R04, R13 |
| **F03** | `storefront-purchase` — Vitrine, Compra e Gateway Simulado | Vitrine pública, serviço transacional `createTicketPurchase` (R07), worker assíncrono `payment_jobs` (R08), tela "Meus ingressos" (R09), exibição `Ingressos esgotados`. | R02, R03, R05, R06, R07, R08, R09 |
| **F04** | `checkin` — Check-in na Portaria | Validação de código na página de gestão com ordem estrita 1→5 de R10, flag `checkedIn` separada do status e serialização contra cancelamento/duplicidade. | R04, R09, R10, R11 |
| **F05** | `cancellation` — Cancelamento Irreversível | Cancelar evento publicado na página de gestão, transicionar `confirmed → refunded` e `pending → cancelled` em ≤10 s, impedir edição/venda/republicação e blindar contra gateway tardio. | R02, R04, R05, R11 |
| **F06** | `event-dashboard` — Painel do Evento | Exibição consolidada na página de gestão (vitrine + API): Confirmados, Pendentes, Check-ins, Vagas disponíveis, Receita com snapshot histórico e Estornados. | R03, R04, R05, R12, R13 |
| **F07** | `partner-api` — API de Parceiros | As 3 rotas fixas autenticadas por `X-Api-Key`, ordem estrita `401 → 422 → 404 → 409`, reuso de `createTicketPurchase` e consulta cross-canal. | R02, R05, R06, R07, R08, R09 |

---

## 5. Contrato de Integração (`Provides` / `Consumes`)

| Feature | Provê (`Provides`) | Consome (`Consumes`) |
|---|---|---|
| **F01** | Sessão opaca (`requireAuth`, `requireOrganizer`, `requireParticipant`), hash `scrypt`, tabela `users`/`sessions`, seed de Org A, Org B e Participante. | Fundação (Wave 0): DB, config, Fastify, Vite. |
| **F02** | CRUD de `events`, estados `draft`/`published`, página shell `/organizer/events/:id`, helper `assertEventOwner`, listagem pública de base. | **F01** (`requireOrganizer`, `session.userId`). |
| **F03** | Vitrine pública, `createTicketPurchase(tx/input)` (R07 + snapshot `price_cents`), worker `payment_jobs` (R08), códigos únicos `tickets.code`, tela "Meus ingressos" (R09), regra `occupiedSeats`. | **F01** (usuário autenticado para compra web e "Meus ingressos"), **F02** (eventos `published`, `capacity`, `price_cents`, `startsAt`). |
| **F04** | Endpoint `POST /api/organizer/events/:id/check-in` e componente `CheckInPanel` na página de gestão. | **F01** (`requireOrganizer`), **F02** (`assertEventOwner`, shell da página de gestão), **F03** (`tickets.code`, `tickets.status`, `tickets.checked_in`). |
| **F05** | Endpoint `POST /api/organizer/events/:id/cancel` e componente `CancelEventPanel` na página de gestão, transição atômica `refunded`/`cancelled` e encerramento de `payment_jobs`. | **F01** (`requireOrganizer`), **F02** (`events.status`, `assertEventOwner`, bloqueio de edição), **F03** (`tickets`, `payment_jobs` ativos). |
| **F06** | Endpoint `GET /api/organizer/events/:id/dashboard` e componente `EventDashboardPanel` com métricas de R12. | **F01** (`requireOrganizer`), **F02** (`events.capacity`, `events.status`, `assertEventOwner`), **F03** (`tickets.status`, `tickets.price_cents`, `tickets.checked_in`). |
| **F07** | Rotas fixas `GET /api/partner/events`, `POST /api/partner/events/:eventId/purchases`, `GET /api/partner/tickets/:ticketId` e auth `X-Api-Key`. | **F02** (eventos `published` e não cancelados), **F03** (`createTicketPurchase`, leitura de `tickets` cross-canal, `availableSeats`). |

> **Nota de fronteira:** `F04`, `F05`, `F06` e `F07` não dependem umas das outras para compilar ou testar isoladamente — todas operam sobre o contrato congelado das tabelas `events`, `tickets` e `payment_jobs` definido na Wave 0 e populado por `F02`/`F03`. Os efeitos cruzados entre elas (ex.: `F05` cancelando evento e `F04` exibindo `Evento cancelado`, `F06` somando check-in de `F04` e estorno de `F05`, `F07` retornando `404` após `F05`) são cobertos pelos critérios cross-feature.

---

## 6. Grafo de Dependências e Waves

```mermaid
flowchart LR
    W0["Wave 0: Fundação & Harness"] --> F01["F01: Auth & RBAC (W1)"]
    F01 --> F02["F02: Gestão de Eventos (W2)"]
    F01 --> F03["F03: Vitrine, Compra & Gateway (W2)"]
    F02 --> F03

    F01 --> F04["F04: Check-in (W3*)"]
    F02 --> F04
    F03 --> F04

    F01 --> F05["F05: Cancelamento (W3*)"]
    F02 --> F05
    F03 --> F05

    F01 --> F06["F06: Painel (W3*)"]
    F02 --> F06
    F03 --> F06

    F02 --> F07["F07: API de Parceiros (W3*)"]
    F03 --> F07
```

| Wave | Features | Execução | Estratégia Git |
|---|---|---|---|
| **Wave 0** | Fundação (monorepo, Docker, migrations SQL, `withEventLock`, seed, shell API/Web) | Sequencial | Direto na `main` (ou PR inicial) |
| **Wave 1** | `F01` (Auth & RBAC) | Sequencial | Branch + PR → `main` |
| **Wave 2** | `F02` (Eventos) → depois `F03` (Vitrine, Compra & Gateway) | Sequencial | Branches + PRs em ordem → `main` |
| **Wave 3** *(Paralela)* | **`F04` (Check-in), `F05` (Cancelamento), `F06` (Painel), `F07` (API de Parceiros)** | **4 branches simultâneas** | **4 PRs paralelos** → merge na `main` |
| **Wave 4** | Integração final, fluxo completo de validação na `main`, documentação de uso e `state.json` | Sequencial | Clone limpo contra `main` |

Manter `F04`, `F05`, `F06`, `F07` na mesma Wave 3 maximiza o aproveitamento e deixa a prova temporal de PRs paralelos inequívoca.

---

## 7. Critérios de Aceite por Feature (AC)

### F01 — Auth & RBAC

- `AC-F01-01`: Visitante cria conta de participante (nome, e-mail, senha), realiza login e logout; sessão persiste em reload via cookie `HttpOnly`.
- `AC-F01-02`: Organizadores A e B e participante da seed conseguem fazer login; não existe endpoint nem tela pública de cadastro de organizador.
- `AC-F01-03`: Visitante e participante não acessam área nem rotas `/api/organizer/*` (`401`/`403`) (R13).

### F02 — Gestão de Eventos

- `AC-F02-01`: Evento exige nome, data/hora de início no futuro, local, lotação inteira ≥ 1 e preço > 0; data no passado é rejeitada ao criar **e** ao editar (R01).
- `AC-F02-02`: Todo evento nasce `draft` e não aparece na vitrine pública até ser publicado (R02).
- `AC-F02-03`: Reduzir lotação abaixo das vagas ocupadas é rejeitado; aumentar (ou igualar) é aceito; editar preço não altera ingressos já existentes (R03).
- `AC-F02-04`: Cada evento possui URL própria de gestão (`/organizer/events/:id`) (R04).
- `AC-F02-05`: Organizador B acessando lista ou URL direta de evento de A não vê nenhum dado de A (nome, números ou ingressos) (R13).

### F03 — Vitrine, Compra & Gateway

- `AC-F03-01`: Vitrine exibe apenas eventos publicados e não cancelados (R02).
- `AC-F03-02`: Compra na vitrine cria 1 ingresso `pending`, ocupa vaga imediatamente e responde sem esperar o gateway (R05, R06).
- `AC-F03-03`: Cartão inválido (≠16 dígitos) é rejeitado antes de criar ingresso. Finais `0001`/`0002`/outros respondem em 2–5 s; `0003`/`0004` em 30–40 s. Aprovação vira `confirmed`; recusa vira `declined` e libera vaga (R08).
- `AC-F03-04`: Sem vaga disponível, vitrine exibe `Ingressos esgotados` e compra é recusada; compras simultâneas nunca excedem a lotação (R07).
- `AC-F03-05`: Cada ingresso recebe código único; "Meus ingressos" mostra evento, status e código (R09).

### F04 — Check-in

- `AC-F04-01`: Na página de gestão, o check-in aplica a ordem exata 1→5 de R10: `Ingresso inválido para este evento` → `Evento cancelado` → `Ingresso não confirmado` → `Ingresso já utilizado` → `Entrada liberada` (R04, R10).
- `AC-F04-02`: Ingresso de outro evento ou código inexistente resulta em `Ingresso inválido para este evento` (R09, R10).
- `AC-F04-03`: Check-in mantém `status = confirmed` e marca apenas `checked_in = true`.

### F05 — Cancelamento

- `AC-F05-01`: Organizador dono pode cancelar evento publicado; evento sai da vitrine, não pode ser editado nem republicado e o cancelamento é irreversível (R02, R04, R11).
- `AC-F05-02`: Em até 10 s, ingressos `confirmed` viram `refunded` e `pending` viram `cancelled`; vagas disponíveis viram `0` (R05, R11).
- `AC-F05-03`: Resposta tardia do gateway (ex.: cartão `0003` ou `0004` em 30–40 s) não altera `cancelled` nem `refunded` (R11).

### F06 — Painel

- `AC-F06-01`: Painel na página de gestão exibe Confirmados (inclui check-ins), Pendentes, Check-ins (apenas confirmados com check-in), Vagas disponíveis, Receita e Estornados (R04, R05, R12).
- `AC-F06-02`: Receita soma `price_cents` vigente no momento de cada compra apenas de ingressos `confirmed` (R03, R12).
- `AC-F06-03`: Painel respeita isolamento de organizador e não pode ser consultado por outro organizador, participante ou visitante (R13).

### F07 — API de Parceiros

- `AC-F07-01`: As 3 rotas exigem `X-Api-Key`; ausente/inválida retorna `401 {"error":"unauthorized"}`.
- `AC-F07-02`: `GET /api/partner/events` retorna apenas eventos publicados e não cancelados com `id`, `name`, `startsAt`, `priceCents`, `availableSeats` (R02, R05).
- `AC-F07-03`: `POST /api/partner/events/:eventId/purchases` verifica na ordem `401 → 422 invalid_request → 404 event_not_available → 409 sold_out` e retorna `202` com `ticketId`, `code`, `status: "pending"` (R06, R07).
- `AC-F07-04`: Em duas rodadas com eventos novos de lotação 5, 30 compras simultâneas retornam exatamente `5 × 202` e `25 × 409` (R07).
- `AC-F07-05`: `GET /api/partner/tickets/:ticketId` retorna `200` com `ticketId`, `code`, `eventId`, `status`, `checkedIn` para qualquer canal (web ou API), ou `404 {"error":"ticket_not_found"}` (R08, R09).

---

## 8. Critérios Cross-Feature (XF)

Mínimo de 1 critério por aresta do grafo de dependências.

| ID | Aresta(s) | Critério verificável | Coberto no contrato |
|---|---|---|---|
| **XF-01** | `F01 → F02` | Organizador B autenticado por F01 recebe `403`/`404` e tela sem dados ao acessar URL de gestão criada por A em F02; participante recebe `403`. | `F02` |
| **XF-02** | `F01 → F03` | Participante recém-criado em F01 compra ingresso na vitrine (F03) e enxerga o ingresso em "Meus ingressos"; visitante não logado não conclui compra autenticada. | `F03` |
| **XF-03** | `F02 → F03` | Evento em `draft` (F02) não aparece na vitrine (F03); após publicado, aparece com preço/lotação certos e bloqueia redução de lotação abaixo de `pending + confirmed` criados por F03. | `F03` |
| **XF-04** | `F01/F02 → F04` | Somente o organizador dono (F01/F02) executa check-in na página de gestão do próprio evento. | `F04` |
| **XF-05** | `F03 → F04` | Código único gerado em F03 (web ou API) libera entrada em F04 quando `confirmed`, recusa quando `pending`/`declined` e rejeita em evento diferente. | `F04` |
| **XF-06** | `F01/F02 → F05` | Somente o organizador dono (F01/F02) cancela o evento publicado; após F05, `PATCH` de edição e republicação em F02 são rejeitados. | `F05` |
| **XF-07** | `F03 → F05` | Ingressos `pending` (cartão lento `0003`) e `confirmed` criados por F03 passam a `cancelled` e `refunded` em ≤10 s após F05 e não mudam após 45 s. | `F05` |
| **XF-08** | `F01/F02 → F06` | Painel em F06 respeita ownership de F01/F02 e reflete `capacity`/`status` (incluindo `availableSeats = 0` quando cancelado). | `F06` |
| **XF-09** | `F03 → F06` | Compras web e API com preços diferentes antes e depois de edição (R03) somam receita correta em F06 e refletem `pending`, `confirmed`, `checkIns` e `refunded`. | `F06` |
| **XF-10** | `F02 → F07` | Evento `draft` ou `cancelled` (F02/F05) não aparece em `GET /api/partner/events` e devolve `404 event_not_available` no `POST` de F07. | `F07` |
| **XF-11** | `F03 → F07` | Compra criada via F07 reduz `availableSeats`, bloqueia vitrine com `Ingressos esgotados` e aparece em `GET /api/partner/tickets/:ticketId` mesmo quando comprada na vitrine. | `F07` |

---

## 9. Matriz de Rastreabilidade R01–R13

| Regra | Critérios que citam | Features |
|---|---|---|
| **R01** | `AC-F02-01` | F02 |
| **R02** | `AC-F02-02`, `AC-F03-01`, `AC-F05-01`, `AC-F07-02`, `XF-03`, `XF-10` | F02, F03, F05, F07 |
| **R03** | `AC-F02-03`, `AC-F06-02`, `XF-03`, `XF-09` | F02, F03, F06 |
| **R04** | `AC-F02-04`, `AC-F04-01`, `AC-F05-01`, `AC-F06-01` | F02, F04, F05, F06 |
| **R05** | `AC-F03-02`, `AC-F05-02`, `AC-F06-01`, `AC-F07-02`, `XF-08`, `XF-11` | F03, F05, F06, F07 |
| **R06** | `AC-F03-02`, `AC-F07-03` | F03, F07 |
| **R07** | `AC-F03-04`, `AC-F07-03`, `AC-F07-04`, `XF-11` | F03, F07 |
| **R08** | `AC-F03-03`, `AC-F07-05` | F03, F07 |
| **R09** | `AC-F03-05`, `AC-F04-02`, `AC-F07-05`, `XF-02`, `XF-05` | F03, F04, F07 |
| **R10** | `AC-F04-01`, `AC-F04-02`, `XF-05` | F04 |
| **R11** | `AC-F05-01`, `AC-F05-02`, `AC-F05-03`, `XF-06`, `XF-07`, `XF-10` | F05 |
| **R12** | `AC-F06-01`, `AC-F06-02`, `XF-09` | F06 |
| **R13** | `AC-F01-03`, `AC-F02-05`, `AC-F06-03`, `XF-01`, `XF-04`, `XF-06`, `XF-08` | F01, F02, F04, F05, F06 |

---

## 10. Fora de Escopo

- Deploy e qualquer ambiente além do local.
- Gateway de pagamento real, envio de e-mail e notificações.
- App mobile e refinamento visual/design (nenhum critério avalia design).
- Cadastro de organizador pelo produto.
- Mais de 1 ingresso por compra, mapa de assentos, cancelamento ou transferência de ingresso pelo participante.
- Atualização em tempo real (recarregar a página para ver o status novo basta).
- Fuso horário avançado (datas de teste têm ≥1 dia de folga).
