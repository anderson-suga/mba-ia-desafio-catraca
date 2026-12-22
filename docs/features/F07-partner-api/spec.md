# F07 — API de Parceiros (`partner-api`)

## Visão

A feature implementa a API de parceiros com contrato fixo: as 3 rotas autenticadas por `X-Api-Key`, a ordem estrita de verificação de erros `401 → 422 → 404 → 409`, o reuso de `createTicketPurchase` e a consulta de ingressos cross-canal (web ou API). Não há componente de frontend nesta feature.

## Módulos alvo

- `apps/api/src/modules/partner/*`
- `apps/api/tests/partner.test.ts`

## Autenticação

Hook dedicado `requirePartnerApiKey`:

- Exige o header `X-Api-Key` comparado via `crypto.timingSafeEqual` (checar tamanho antes).
- Ausente/inválida → `401 {"error":"unauthorized"}`.

## Rotas fixas

### 1. `GET /api/partner/events`

- `200` com array de objetos `{ id, name, startsAt, priceCents, availableSeats }`.
- Somente eventos com `status = 'published'` e não cancelados.
- `availableSeats` segue R05 (`capacity - (pending + confirmed)`; `0` em evento cancelado).

### 2. `POST /api/partner/events/:eventId/purchases`

- Usa `schema.safeParse` (nunca erro `400` do Fastify!).
- Corpo: `{ "buyerEmail": "ana@example.com", "cardNumber": "4000000000000001" }`.
- Ordem estrita de verificação (depois da chave):
  1. `401 unauthorized` — chave ausente/inválida.
  2. `422 invalid_request` — campo faltando, e-mail inválido, `cardNumber` ≠ 16 dígitos (JSON inválido também é tratado como `422`).
  3. `404 event_not_available` — evento inexistente, `draft` ou `cancelled`.
  4. `409 sold_out` — sem vaga disponível.
  5. `202 { ticketId, code, status: "pending" }` via `createTicketPurchase({ channel: 'partner', userId: null })`.

### 3. `GET /api/partner/tickets/:ticketId`

- `200 { ticketId, code, eventId, status, checkedIn }` de **qualquer canal** (`web` ou `partner`).
- `status` em inglês (`pending`, `confirmed`, `declined`, `cancelled`, `refunded`); `checkedIn` booleano.
- ID inexistente → `404 {"error":"ticket_not_found"}`.

Compras pela API não ficam vinculadas a contas de participante, mas valem para lotação, painel, check-in e cancelamento exatamente como as da vitrine.

## Regras de domínio

- As 3 rotas exigem `X-Api-Key`; ausente/inválida retorna `401 {"error":"unauthorized"}` (AC-F07-01).
- `GET /api/partner/events` retorna apenas eventos publicados e não cancelados com `id`, `name`, `startsAt`, `priceCents`, `availableSeats` (AC-F07-02, R02, R05).
- `POST /api/partner/events/:eventId/purchases` verifica na ordem `401 → 422 invalid_request → 404 event_not_available → 409 sold_out` e retorna `202` com `ticketId`, `code`, `status: "pending"` (AC-F07-03, R06, R07).
- Em duas rodadas com eventos novos de lotação 5, 30 compras simultâneas retornam exatamente `5 × 202` e `25 × 409` (AC-F07-04, R07).
- `GET /api/partner/tickets/:ticketId` retorna `200` com `ticketId`, `code`, `eventId`, `status`, `checkedIn` para qualquer canal (web ou API), ou `404 {"error":"ticket_not_found"}` (AC-F07-05, R08, R09).
- Evento `draft` ou `cancelled` não aparece em `GET /api/partner/events` e devolve `404 event_not_available` no `POST` (XF-10).
- Compra criada via API ocupa vaga na vitrine (exibindo `Ingressos esgotados` quando zera), entra no cálculo de `availableSeats` e aparece em `GET /api/partner/tickets/:ticketId` mesmo quando comprada na vitrine (XF-11).

## Compatibilidade

- Consome de F02: eventos `published` e não cancelados.
- Consome de F03: `createTicketPurchase`, leitura de `tickets` cross-canal, `availableSeats`.
