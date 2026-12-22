# F05 — Plano de Implementação (`cancellation`)

Etapas ordenadas de implementação. Waves 0–2 devem estar concluídas na `main` antes do início. Esta feature roda em paralelo com F04, F06 e F07 na Wave 3.

## Etapas

1. **Serviço de cancelamento atômico respeitando ordem global de locks.** Implementar a transição: `SELECT ... FOR UPDATE` em `events`, validação de `organizer_id` e `status === 'published'`, `UPDATE events SET status = 'cancelled'`, `UPDATE tickets` (`confirmed → refunded`, `pending → cancelled`) e encerramento de `payment_jobs` (`processed_at = now()`, `resolution = 'skipped_event_cancelled'`).
2. **Rota HTTP.** Implementar `POST /api/organizer/events/:id/cancel` com `requireOrganizer` e `assertEventOwner`.
3. **UI no slot de `EventManagePage.tsx`.** Montar `CancelEventPanel` no slot `CancelEventSlot`, com botão de cancelar (confirmação simples) e ocultação/desabilitação de edição/republicação quando `status === 'cancelled'`.
4. **Testes.** Incluir corrida real com gateway lento (`0003`/`0004` em delay configurável e também validação no delay real) garantindo imutabilidade de `cancelled` e `refunded`.

## Testes a escrever

- Cancelar evento `published` muda status para `cancelled`, remove da vitrine e bloqueia `PATCH` de edição e republicação.
- Em ≤10 s após cancelar, `confirmed` viram `refunded`, `pending` viram `cancelled` e `declined` permanecem `declined`; `availableSeats` passa a `0`.
- Ingresso `pending` com cartão lento (`0003`/`0004`) cancelado antes dos 30 s permanece `cancelled` após 45 s (e após tick do worker).
- Org B, participante e visitante não conseguem cancelar evento de A; tentar cancelar evento `draft` ou já `cancelled` é rejeitado.
