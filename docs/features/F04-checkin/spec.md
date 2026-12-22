# F04 — Check-in na Portaria (`checkin`)

## Visão

A feature implementa o check-in de ingressos na página de gestão do evento. A validação segue a ordem estrita 1→5 de R10, mantém a flag `checkedIn` separada do status do ingresso e serializa operações contra cancelamento e duplicidade.

## Módulos alvo

- `apps/api/src/modules/checkin/*`
- `apps/web/src/features/checkin/*`
- `apps/api/tests/checkin.test.ts`

## Rota API

`POST /api/organizer/events/:id/check-in`

- Proteção: `requireOrganizer` + `assertEventOwner`.
- Body: `{ code: string }`.

## Ordem estrita de validação (dentro da transação)

Transação com `events FOR UPDATE` → `tickets`:

1. Normaliza `code = raw.trim().toUpperCase()`.
2. Não existe ou pertence a outro evento → `Ingresso inválido para este evento`
3. `event.status === 'cancelled'` → `Evento cancelado`
4. `ticket.status !== 'confirmed'` → `Ingresso não confirmado`
5. `ticket.checked_in === true` → `Ingresso já utilizado`
6. Atualiza `checked_in = true, checked_in_at = now()` (mantém `status = 'confirmed'`) → `Entrada liberada`

A primeira situação verdadeira da lista define a mensagem exibida. Em evento cancelado, a mensagem `Evento cancelado` pode aparecer no lugar do campo de check-in; se o campo continuar disponível, vale a lista (R10).

## UI (`CheckInPanel`)

- Campo para informar o código do ingresso.
- Exibição da mensagem exata retornada pela API.
- Se o evento estiver cancelado, pode exibir `Evento cancelado` no lugar do campo ou manter a ordem 1→5.

## Regras de domínio

- Check-in aplica a ordem exata 1→5: `Ingresso inválido para este evento` → `Evento cancelado` → `Ingresso não confirmado` → `Ingresso já utilizado` → `Entrada liberada` (AC-F04-01, R04, R10).
- Ingresso de outro evento ou código inexistente resulta em `Ingresso inválido para este evento` (AC-F04-02, R09, R10).
- Check-in mantém `status = confirmed` e marca apenas `checked_in = true` (AC-F04-03).
- Somente o organizador dono executa check-in na página de gestão do próprio evento (XF-04, R13).
- Código único gerado em F03 (web ou API) libera entrada quando `confirmed`, recusa quando `pending`/`declined` e rejeita em evento diferente (XF-05).

## Compatibilidade

- Consome de F01: `requireOrganizer`.
- Consome de F02: `assertEventOwner`, shell da página de gestão (`EventManagePage.tsx`, slot `CheckInSlot`).
- Consome de F03: `tickets.code`, `tickets.status`, `tickets.checked_in`.
