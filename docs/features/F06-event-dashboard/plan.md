# F06 — Plano de Implementação (`event-dashboard`)

Etapas ordenadas de implementação. Waves 0–2 devem estar concluídas na `main` antes do início. Esta feature roda em paralelo com F04, F05 e F07 na Wave 3.

## Etapas

1. **Query agregada.** Implementar a consulta única com `COUNT FILTER` / `SUM FILTER` para `confirmed`, `pending`, `checkIns`, `availableSeats` (`0` se cancelado), `revenueCents` (snapshot histórico de `price_cents` apenas em `confirmed`) e `refunded`.
2. **Rota HTTP.** Implementar `GET /api/organizer/events/:id/dashboard` com `requireOrganizer`, `assertEventOwner` e `Cache-Control: no-store`.
3. **Componente UI no slot de `EventManagePage.tsx`.** Montar `EventDashboardPanel` no slot `DashboardSlot`, exibindo os 6 indicadores formatados em PT-BR (incluindo `R$ X,XX` para receita).
4. **Testes.** Cobrir mistura web+API, mudança de preço (R03/R12), check-in não decrementando confirmados, e evento cancelado (`availableSeats = 0`, `revenueCents = 0`, `checkIns = 0`, `refunded` correto).

## Testes a escrever

- Painel exibe corretamente os 6 números (`Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`) somando compras web e API.
- Compras feitas antes e depois de alterar preço (ex.: 2× R$ 100 + 1× R$ 150) mostram Receita `R$ 350,00`; `declined`/`pending`/`cancelled`/`refunded` não entram na receita.
- Ingresso `confirmed` com `checked_in = true` continua contado em `Confirmados` e soma `1` em `Check-ins`.
- Em evento cancelado, `Vagas disponíveis = 0`, `Confirmados = 0`, `Pendentes = 0`, `Check-ins = 0`, `Receita = R$ 0,00` e `Estornados` conta os anteriormente confirmados.
- Org B, participante e visitante recebem bloqueio sem dados ao acessar `/api/organizer/events/:id/dashboard` de evento de A.
