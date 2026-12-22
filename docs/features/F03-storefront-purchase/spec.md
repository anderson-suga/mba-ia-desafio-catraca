# F03 — Vitrine, Compra e Gateway Simulado (`storefront-purchase`)

## Visão

A feature implementa a vitrine pública, o núcleo transacional de compra (`createTicketPurchase`), o worker assíncrono do gateway simulado (`payment_jobs`) e a tela "Meus ingressos". É o coração do produto: garante R05–R09 e o snapshot de preço de R03.

## Módulos alvo

- `apps/api/src/modules/storefront/*` — rotas públicas e "Meus ingressos"
- `apps/api/src/modules/tickets/purchase.service.ts` — `createTicketPurchase` + `generateTicketCode`
- `apps/api/src/modules/gateway/worker.ts` — `startPaymentWorker`, polling `250 ms` em `payment_jobs`
- `apps/web/src/features/storefront/*` — vitrine `/`, detalhe/compra `/events/:id`, "Meus ingressos" `/my-tickets`

## Rotas API

- `GET /api/events` — vitrine pública; retorna somente eventos `published` e não cancelados, com `availableSeats = capacity - count(pending + confirmed)`.
- `GET /api/events/:id` — detalhe do evento.
- `POST /api/events/:id/purchases` — compra na vitrine (exige participante autenticado).
- `GET /api/my-tickets` — ingressos do participante logado.

## Regras chave

### `createTicketPurchase`

- Serviço transacional reutilizado por F07 (parâmetro `channel: 'web' | 'partner'`, `userId: string | null`).
- Abre transação com `FOR UPDATE` em `events` e faz snapshot do `price_cents` vigente no momento da compra (R03).
- Cada compra é de **1 ingresso** (R06).
- Gera `code` único para o ingresso (`tickets.code`) (R09).
- A compra nasce `pending`, já ocupa vaga e é respondida **sem esperar o gateway** (R05, R06).
- Validação do cartão `/^\d{16}$/` ocorre **antes** de abrir transação/inserir ingresso; salva apenas `card_last4`.
- Sem vaga disponível, a compra é recusada (`409 sold_out` na API) (R07).

### Worker do gateway (`payment_jobs`)

- Polling a cada `250 ms`.
- Usa o relógio do Postgres (`now()`).
- Trava `events` antes de `tickets` e faz `UPDATE tickets ... WHERE id = $1 AND status = 'pending'`.
- Final `0001` → `confirmed`; final `0002` e outros → `declined` e libera vaga; finais `0003`/`0004` demoram 30–40 s (R08).
- Boot e shutdown limpos via `SIGTERM`.

### UI

- Vitrine `/` lista eventos publicados.
- Detalhe/compra `/events/:id`.
- Vitrine exibe `Ingressos esgotados` quando `availableSeats === 0` **e** também caso a tentativa de compra retorne `409 sold_out` (R07).
- "Meus ingressos" `/my-tickets` mostra nome do evento, status em português (`pendente`, `confirmado`, `recusado`, `cancelado`, `estornado`) e código único (R09).
- Visitante não logado é redirecionado/bloqueado ao tentar comprar na vitrine.

## Regras de domínio

- Vitrine exibe apenas eventos publicados e não cancelados (AC-F03-01, R02).
- Compra na vitrine cria 1 ingresso `pending`, ocupa vaga imediatamente e responde sem esperar o gateway (AC-F03-02, R05, R06).
- Cartão inválido (≠16 dígitos) é rejeitado antes de criar ingresso. Finais `0001`/`0002`/outros respondem em 2–5 s; `0003`/`0004` em 30–40 s. Aprovação vira `confirmed`; recusa vira `declined` e libera vaga (AC-F03-03, R08).
- Sem vaga disponível, vitrine exibe `Ingressos esgotados` e compra é recusada; compras simultâneas nunca excedem a lotação (AC-F03-04, R07).
- Cada ingresso recebe código único; "Meus ingressos" mostra evento, status e código (AC-F03-05, R09).

## Compatibilidade

- Consome de F01: usuário autenticado para compra web e "Meus ingressos".
- Consome de F02: eventos `published`, `capacity`, `price_cents`, `startsAt`.
- Provê para F04, F05, F06 e F07: `tickets.code`, `tickets.status`, `tickets.checked_in`, `tickets.price_cents`, `createTicketPurchase`, `payment_jobs`, `availableSeats`.
