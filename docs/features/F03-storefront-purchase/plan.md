# F03 — Plano de Implementação (`storefront-purchase`)

Etapas ordenadas de implementação. F01 e F02 devem estar entregues antes do início.

## Etapas

1. **`purchase.service.ts` com `FOR UPDATE` e snapshot `price_cents`.** Implementar `createTicketPurchase(tx/input)` com parâmetros `channel: 'web' | 'partner'` e `userId: string | null`, geração de `code` único, ocupação de vaga (`pending + confirmed`) e validação de cartão `/^\d{16}$/` antes da transação.
2. **Worker `payment_jobs` + boot/shutdown limpo via `SIGTERM`.** Polling `250 ms`, relógio do Postgres (`now()`), trava `events` antes de `tickets`, `UPDATE ... WHERE id = $1 AND status = 'pending'`, aplicando a tabela do gateway simulado (aprova `0001`, recusa `0002`/outros, atraso de `0003`/`0004`).
3. **Rotas públicas e `my-tickets`.** `GET /api/events` (somente `published`, com `availableSeats`), `GET /api/events/:id`, `POST /api/events/:id/purchases` e `GET /api/my-tickets`.
4. **UI vitrine, compra e "Meus ingressos".** Páginas `/`, `/events/:id` e `/my-tickets`, com `Ingressos esgotados` quando `availableSeats === 0` ou em resposta a `409 sold_out`, e status em PT-BR.
5. **Testes unitários/integração.** Incluir concorrência real R07 (várias rodadas) e liberação após `declined`.

## Testes a escrever

- Vitrine (`/` e `GET /api/events`) mostra só eventos `published` (exclui `draft`).
- Participante logado (F01) compra na vitrine: resposta imediata, ingresso nasce `pendente` em "Meus ingressos" e já reduz `availableSeats`.
- Cartão `0001` confirma em ≤5 s; `0002`/outros recusam em ≤5 s e liberam vaga; `0003`/`0004` ficam pendentes antes de 30 s e resolvem até 45 s; cartão inválido (`"123"`) é rejeitado antes de criar ticket.
- Com `availableSeats === 0` (inclusive por ingressos `pending`), vitrine exibe `Ingressos esgotados` e API retorna `409 sold_out`. Rajada concorrente (30× para lotação 5) em 2+ eventos resulta em exatamente `5` aceitos e `25` recusados.
- Cada compra gera `code` único; "Meus ingressos" exibe evento, status em PT-BR e código. Visitante não logado é redirecionado/bloqueado ao tentar comprar na vitrine.
- Com ingressos `pending + confirmed` criados em F03, tentativa de reduzir lotação em F02 abaixo desse total é rejeitada.
