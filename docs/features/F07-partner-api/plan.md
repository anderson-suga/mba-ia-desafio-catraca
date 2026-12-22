# F07 — Plano de Implementação (`partner-api`)

Etapas ordenadas de implementação. Waves 0–2 devem estar concluídas na `main` antes do início; `PARTNER_API_KEY` configurada. Esta feature roda em paralelo com F04, F05 e F06 na Wave 3 e não toca no frontend.

## Etapas

1. **Hook `requirePartnerApiKey`.** Exigir o header `X-Api-Key` comparado via `crypto.timingSafeEqual` (checar tamanho antes); ausente/inválida → `401 {"error":"unauthorized"}`.
2. **Schemas Zod e tratamento de JSON inválido como `422`.** Usar `schema.safeParse` em todos os handlers (nunca erro `400` do Fastify!); corpo inválido (campo faltando, e-mail mal formado, cartão sem 16 dígitos) → `422 {"error":"invalid_request"}`.
3. **3 handlers reutilizando `createTicketPurchase`.**
   - `GET /api/partner/events` — somente `published`, com `{ id, name, startsAt, priceCents, availableSeats }`.
   - `POST /api/partner/events/:eventId/purchases` — ordem `401 → 422 invalid_request → 404 event_not_available → 409 sold_out → 202 { ticketId, code, status: "pending" }` via `createTicketPurchase({ channel: 'partner', userId: null })`.
   - `GET /api/partner/tickets/:ticketId` — `200 { ticketId, code, eventId, status, checkedIn }` de qualquer canal ou `404 {"error":"ticket_not_found"}`.
4. **Testes.** Testes das 3 rotas, ordem de erros e teste de concorrência R07 (30× simultâneas em 2+ eventos novos).

## Testes a escrever

- Nas 3 rotas, sem `X-Api-Key` e com chave inválida, resposta é `401 {"error":"unauthorized"}`.
- `GET /api/partner/events` retorna apenas `published` com os 5 campos exatos; eventos `draft` ou `cancelled` ficam fora.
- `POST .../purchases` com `cardNumber: "123"` ou e-mail inválido ou campo faltando retorna `422 {"error":"invalid_request"}` mesmo para evento inexistente/cancelado/esgotado; payload válido em evento inexistente/draft/cancelled retorna `404 {"error":"event_not_available"}`; sem vaga retorna `409 {"error":"sold_out"}`; válido com vaga retorna `202 { ticketId, code, status: "pending" }`.
- Em duas rodadas (2 eventos novos de lotação 5), 30 compras simultâneas via `xargs -P 30` retornam exatamente `5 × 202` e `25 × 409`.
- `GET /api/partner/tickets/:ticketId` retorna ingresso comprado via vitrine e via API com `status` em inglês e `checkedIn` booleano; ID inexistente retorna `404 {"error":"ticket_not_found"}`.
- Compra via API ocupa vaga na vitrine (exibindo `Ingressos esgotados` quando zera) e entra no cálculo de `availableSeats`.
