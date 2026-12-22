# F06 — Painel do Evento (`event-dashboard`)

## Visão

A feature implementa o painel consolidado do evento na página de gestão, somando vendas da vitrine e da API conforme as definições de R12. A receita usa o snapshot histórico do preço vigente no momento de cada compra (R03, R12).

## Módulos alvo

- `apps/api/src/modules/dashboard/*`
- `apps/web/src/features/dashboard/*`
- `apps/api/tests/dashboard.test.ts`

## Rota API

`GET /api/organizer/events/:id/dashboard`

- Proteção: `requireOrganizer` + `assertEventOwner`.
- `Cache-Control: no-store`.

## Query agregada (`COUNT FILTER` / `SUM FILTER`)

| Indicador | Definição |
|---|---|
| `confirmed` | `status = 'confirmed'` (inclui `checked_in = true`) |
| `pending` | `status = 'pending'` |
| `checkIns` | `status = 'confirmed' AND checked_in = true` |
| `availableSeats` | `0` se `event.status === 'cancelled'`, senão `capacity - (confirmed + pending)` |
| `revenueCents` | `SUM(price_cents)` onde `status = 'confirmed'` (snapshot histórico!) |
| `refunded` | `status = 'refunded'` |

## UI (`EventDashboardPanel`)

Exibe os 6 indicadores formatados em PT-BR (incluindo `R$ X,XX` para receita):

- Confirmados (inclui check-ins)
- Pendentes
- Check-ins (apenas confirmados com check-in)
- Vagas disponíveis
- Receita
- Estornados

## Regras de domínio

- Painel na página de gestão exibe Confirmados (inclui check-ins), Pendentes, Check-ins (apenas confirmados com check-in), Vagas disponíveis, Receita e Estornados (AC-F06-01, R04, R05, R12).
- Receita soma `price_cents` vigente no momento de cada compra apenas de ingressos `confirmed` (AC-F06-02, R03, R12).
- Painel respeita isolamento de organizador e não pode ser consultado por outro organizador, participante ou visitante (AC-F06-03, R13).
- Painel reflete `capacity`/`status` (incluindo `availableSeats = 0` quando cancelado) (XF-08).
- Compras web e API com preços diferentes antes e depois de edição somam receita correta e refletem `pending`, `confirmed`, `checkIns` e `refunded` (XF-09).

## Compatibilidade

- Consome de F01: `requireOrganizer`.
- Consome de F02: `events.capacity`, `events.status`, `assertEventOwner`.
- Consome de F03: `tickets.status`, `tickets.price_cents`, `tickets.checked_in`.
