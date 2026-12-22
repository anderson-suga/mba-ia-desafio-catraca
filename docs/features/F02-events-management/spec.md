# F02 — Gestão de Eventos (`events-management`)

## Visão

A feature cobre o ciclo de vida do evento na área de organizador: criação como rascunho, edição, publicação e a página de gestão com URL própria. Também impõe as validações de R01 (data futura), R03 (lotação vs. vagas ocupadas) e R13 (isolamento por organizador).

## Módulos alvo

- `apps/api/src/modules/events/*`
- `apps/web/src/features/events/*`
- `apps/web/src/pages/EventManagePage.tsx` (shell com slots para F04/F05/F06)

## Rotas API

Todas as rotas usam `requireOrganizer` e `Cache-Control: no-store`.

### `GET /api/organizer/events`

- Filtra `organizer_id = session.userId`.
- Lista apenas os eventos do organizador autenticado.

### `POST /api/organizer/events`

Valida:

- `name` (obrigatório)
- `location` (obrigatório)
- `startsAt > now()` — data de início no futuro (R01)
- `capacity >= 1` inteiro
- `priceCents > 0`

O evento nasce como `draft` (R02).

### `GET /api/organizer/events/:id`

- Valida ownership via `assertEventOwner`.
- Retorna `404` se inexistente ou de outro organizador, **sem vazar dados** (nome, números ou ingressos).

### `PATCH /api/organizer/events/:id`

- Usa `FOR UPDATE`.
- Bloqueia se `status === 'cancelled'` (R11).
- Valida `startsAt > now()` se a data for alterada (R01).
- Valida `capacity >= count(pending + confirmed)` se a lotação for reduzida (R03, R05).
- Mudar preço não altera `price_cents` de ingressos já existentes (R03).

### `POST /api/organizer/events/:id/publish`

- Apenas transição `draft → published`.
- `FOR UPDATE` + validação de ownership.
- Evento publicado e não cancelado é o único que aparece na vitrine e aceita compras (R02).

## Conversão de preço

O frontend aceita entrada em reais (ex.: `100`, `100,00`, `150.00`) e envia `priceCents` inteiro ao backend.

## UI

- `/organizer` — lista de eventos do organizador e criação de evento.
- `/organizer/events/:id` — página de gestão com URL própria (R04): edição, publicação e slots vazios reservados `CheckInSlot`, `CancelEventSlot`, `DashboardSlot` (preenchidos por F04, F05 e F06).

## Regras de domínio

- Evento exige nome, data/hora de início no futuro, local, lotação inteira ≥ 1 e preço > 0; data no passado é rejeitada ao criar **e** ao editar (`422`) (AC-F02-01, R01).
- Todo evento nasce `draft` e não aparece na vitrine pública até ser publicado (AC-F02-02, R02).
- Reduzir lotação abaixo das vagas ocupadas (`pending + confirmed`) é rejeitado (`409`/`422`); aumentar (ou igualar) é aceito; editar preço não altera ingressos já existentes (AC-F02-03, R03).
- Cada evento possui URL própria de gestão (`/organizer/events/:id`) (AC-F02-04, R04).
- Organizador B acessando lista ou URL direta de evento de A não vê nenhum dado de A (nome, números ou ingressos); participante e visitante também são bloqueados (AC-F02-05, R13, XF-01).

## Compatibilidade

- Consome de F01: `requireOrganizer`, `session.userId`.
- Provê para F03, F04, F05, F06 e F07: CRUD de `events`, estados `draft`/`published`/`cancelled`, `assertEventOwner`, shell `/organizer/events/:id`.
