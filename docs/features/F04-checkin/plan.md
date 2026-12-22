# F04 — Plano de Implementação (`checkin`)

Etapas ordenadas de implementação. Waves 0–2 devem estar concluídas na `main` antes do início. Esta feature roda em paralelo com F05, F06 e F07 na Wave 3.

## Etapas

1. **Serviço transacional R10.** Implementar a validação na ordem estrita 1→5 dentro da transação (`events FOR UPDATE` → `tickets`): normalização do código, mensagem `Ingresso inválido para este evento`, `Evento cancelado`, `Ingresso não confirmado`, `Ingresso já utilizado`, gravação de `checked_in = true, checked_in_at = now()` mantendo `status = 'confirmed'`, e mensagem `Entrada liberada`.
2. **Rota HTTP.** Implementar `POST /api/organizer/events/:id/check-in` com `requireOrganizer`, `assertEventOwner` e body `{ code: string }`.
3. **Componente UI no slot de `EventManagePage.tsx`.** Montar `CheckInPanel` no slot `CheckInSlot`, com campo para o código e exibição da mensagem exata retornada.
4. **Testes.** Cobrir as 5 mensagens, código de outro evento, duplo check-in concorrente e ownership.

## Testes a escrever

- Código válido `confirmed` (web ou API) retorna e exibe `Entrada liberada`; repetir o mesmo código retorna `Ingresso já utilizado`.
- Código `pending`, `declined`, `cancelled` ou `refunded` em evento ativo retorna `Ingresso não confirmado`.
- Código inexistente (`ZZZZZZZZ`) ou válido de outro evento retorna `Ingresso inválido para este evento`.
- Em evento cancelado, código válido do evento exibe `Evento cancelado` (ou a área já exibe `Evento cancelado`); código inexistente/outro evento continua priorizado se o campo estiver aberto.
- Após check-in, `tickets.status` permanece `confirmed` e `checked_in = true`.
- Org B, participante e visitante são bloqueados em `POST /api/organizer/events/:id/check-in` de evento de A.
