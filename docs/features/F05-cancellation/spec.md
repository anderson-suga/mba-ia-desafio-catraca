# F05 — Cancelamento Irreversível (`cancellation`)

## Visão

A feature implementa o cancelamento de evento publicado pelo organizador dono. O cancelamento é irreversível: o evento sai da vitrine e da API, não vende mais e não pode ser editado nem republicado. Os ingressos são transicionados em até 10 segundos e ficam blindados contra resposta tardia do gateway.

## Módulos alvo

- `apps/api/src/modules/cancellation/*`
- `apps/web/src/features/cancellation/*`
- `apps/api/tests/cancellation.test.ts`

## Rota API

`POST /api/organizer/events/:id/cancel`

- Proteção: `requireOrganizer` + `assertEventOwner`.

## Transição atômica (síncrona, conclui em ms << 10 s)

1. `SELECT ... FROM events WHERE id = $1 FOR UPDATE`.
2. Validar `organizer_id` e `status === 'published'` (draft ou já cancelado → rejeitado).
3. `UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now()`.
4. `UPDATE tickets SET status = 'refunded', updated_at = now() WHERE event_id = $1 AND status = 'confirmed'`.
5. `UPDATE tickets SET status = 'cancelled', updated_at = now() WHERE event_id = $1 AND status = 'pending'`.
6. `UPDATE payment_jobs SET processed_at = now(), resolution = 'skipped_event_cancelled' WHERE event_id = $1 AND processed_at IS NULL`.

A ordem global de locks (`events` → `tickets` → `payment_jobs`) deve ser respeitada. Ingressos `declined` permanecem `declined`. Após a transição, resposta do gateway que chegue depois não muda `cancelled` nem `refunded` (R11).

## UI (`CancelEventPanel`)

- Botão de cancelar evento publicado (com confirmação simples).
- Ocultação/desabilitação dos controles de edição/republicação quando `status === 'cancelled'`.

## Regras de domínio

- Organizador dono pode cancelar evento publicado; evento sai da vitrine, não pode ser editado nem republicado e o cancelamento é irreversível (AC-F05-01, R02, R04, R11).
- Em até 10 s, ingressos `confirmed` viram `refunded` e `pending` viram `cancelled`; vagas disponíveis viram `0` (AC-F05-02, R05, R11).
- Resposta tardia do gateway (ex.: cartão `0003` ou `0004` em 30–40 s) não altera `cancelled` nem `refunded` (AC-F05-03, R11).
- Somente o organizador dono cancela o evento publicado; após o cancelamento, `PATCH` de edição e republicação em F02 são rejeitados (XF-06).
- Ingressos `pending` (cartão lento `0003`) e `confirmed` criados por F03 passam a `cancelled` e `refunded` em ≤10 s após o cancelamento e não mudam após 45 s (XF-07).

## Compatibilidade

- Consome de F01: `requireOrganizer`.
- Consome de F02: `events.status`, `assertEventOwner`, bloqueio de edição.
- Consome de F03: `tickets`, `payment_jobs` ativos.
