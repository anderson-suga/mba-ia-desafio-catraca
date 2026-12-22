# Catraca — Guia do Agente

Venda de ingressos para eventos pequenos. Este arquivo é a porta de entrada obrigatória antes de qualquer ação no repositório.

## Comandos oficiais

| Comando | O que faz |
|---|---|
| `npm run up` | Build e subida completa via Docker Compose (`-p catraca`), com seed carregada e healthcheck em `http://localhost:3000/api/health`. |
| `npm run down` | Derruba tudo (`docker compose -p catraca down --remove-orphans`) e confirma que nenhuma porta/container do projeto ficou ativo. |
| `npm run gates` | Typecheck + build + suíte de testes (unit, integração, concorrência R07 e corrida R11) contra Postgres de teste efêmero. Precisa passar antes de qualquer merge. |

Endereços: `$WEB = $API = http://localhost:3000`.

## Regras de domínio (R01–R13)

- **R01** — Evento: nome, `startsAt` (futuro ao criar **e** editar), local, `capacity` (inteiro ≥ 1), `priceCents` (> 0).
- **R02** — Todo evento nasce `draft`. Só `published` e não cancelado aparece na vitrine/na API de parceiros e aceita compras.
- **R03** — `capacity` nunca pode ficar menor que `pending + confirmed`. Mudança de preço vale só para compras futuras (snapshot em `tickets.price_cents`).
- **R04** — Cada evento tem página de gestão com URL própria (`/organizer/events/:id`).
- **R05** — Vagas ocupadas = `pending + confirmed`. Vagas disponíveis = `capacity - ocupadas`; em evento cancelado = `0`.
- **R06** — Compra = 1 ingresso, nasce `pending`, ocupa vaga imediatamente e responde sem esperar o gateway.
- **R07** — Sem vaga: vitrine exibe `Ingressos esgotados`, API responde `409 sold_out`. Nunca vende acima da lotação, mesmo com compras simultâneas.
- **R08** — Gateway aprova → `confirmed`; recusa → `declined` e a vaga é liberada.
- **R09** — Todo ingresso tem código único; "Meus ingressos" mostra evento, status e código.
- **R10** — Check-in avalia **nesta ordem**: (1) código inexistente ou de outro evento → `Ingresso inválido para este evento`; (2) evento cancelado → `Evento cancelado`; (3) não confirmado → `Ingresso não confirmado`; (4) já utilizado → `Ingresso já utilizado`; (5) caso contrário → `Entrada liberada`. `checked_in` é coluna separada de `status`.
- **R11** — Cancelamento é irreversível e síncrono na mesma transação: sai da vitrine/API, não edita nem republica; `confirmed → refunded`, `pending → cancelled` em ≤10 s; resposta tardia do gateway não muda nada.
- **R12** — Painel: Confirmados (`confirmed`, inclusive com check-in), Pendentes, Check-ins (`confirmed AND checked_in`), Vagas disponíveis (R05), Receita (`SUM(price_cents)` de `confirmed` com snapshot histórico), Estornados (`refunded`).
- **R13** — Organizador só vê/opera os próprios eventos, inclusive em URL direta. Participante e visitante não acessam a área de organizador.

### Gateway simulado (modo padrão)

| Final do cartão | Resultado | Atraso |
|---|---|---|
| `0001` | `approved` | 2–5 s |
| `0002` | `declined` | 2–5 s |
| `0003` | `approved` | 30–40 s |
| `0004` | `declined` | 30–40 s |
| outro (16 dígitos) | `declined` | 2–5 s |

Cartão fora de 16 dígitos é rejeitado **antes** de criar ingresso. Nunca persistir PAN completo — apenas `card_last4`.

### API de parceiros (contrato fixo)

Header `X-Api-Key` em todas as rotas; ausente/inválida → `401 {"error":"unauthorized"}`.

1. `GET /api/partner/events` → `200` com `id`, `name`, `startsAt`, `priceCents`, `availableSeats` (apenas `published`).
2. `POST /api/partner/events/:eventId/purchases` → ordem estrita `401 unauthorized` → `422 invalid_request` → `404 event_not_available` → `409 sold_out` → `202 { ticketId, code, status: "pending" }`.
3. `GET /api/partner/tickets/:ticketId` → `200 { ticketId, code, eventId, status, checkedIn }` de **qualquer canal**, ou `404 ticket_not_found`.

## Convenções técnicas

- **Ordem global de locks (anti-deadlock):** `events` (`FOR UPDATE`) → `tickets` → `payment_jobs`. Isolamento `READ COMMITTED`.
- **R07:** `SELECT ... FROM events WHERE id = $1 FOR UPDATE` + `COUNT(pending + confirmed)` na mesma transação.
- **R11:** update condicional obrigatório no worker: `UPDATE tickets ... WHERE id = $1 AND status = 'pending'`. Fechar `payment_jobs` no cancelamento (`resolution = 'skipped_event_cancelled'`).
- Worker `payment_jobs` com polling de 250 ms usando `now()` do Postgres.
- Migrations SQL numeradas e **append-only** (`apps/api/migrations/000N_*.sql`). **Nunca** editar migration já aplicada.
- IDs `TEXT` com prefixo (`usr_`, `evt_`, `tkt_`, `job_`); preços em centavos inteiros (`price_cents`).
- Na Partner API usar `schema.safeParse` do Zod dentro do handler (nunca deixar o AJV do Fastify responder `400`); JSON inválido também responde `422 invalid_request`.
- SPA fallback (`index.html`) só para rotas que **não** começam com `/api/`; `/api/*` sem rota responde JSON `404`.
- Cookie `catraca_session`: `HttpOnly; SameSite=Lax; Path=/`; `Secure` conforme `COOKIE_SECURE` (`false` por padrão). Banco guarda apenas `SHA-256(token)`. Senhas com `scrypt` + `timingSafeEqual`.
- `Cache-Control: no-store` em `/api/auth/*`, `/api/organizer/*` e `/api/my-tickets`.
- Status do ingresso na UI (pt-BR): pendente, confirmado, recusado, cancelado, estornado.

## Mapa de artefatos

- `docs/prd.md` — PRD completo (features F01–F07, Provides/Consumes, waves, ACs, XFs, R01–R13).
- `docs/features/<ID>-<slug>/` — `spec.md`, `plan.md`, `contract.md` e `evaluations/` (relatórios imutáveis).
- `docs/state.json` — status de cada feature e caminho do relatório mais recente.
- `README.md` — como rodar, endereços, credenciais, mapa de artefatos e decisões.
- `apps/api/migrations/` — schema SQL append-only.
- `apps/api/src/modules/` — módulos por feature (auth, events, storefront, tickets, gateway, checkin, cancellation, dashboard, partner).
- `apps/web/src/features/` e `apps/web/src/pages/` — UI por feature.

## Higiene Git (inegociável)

1. Nenhum arquivo versionado pode citar o diretório de material de planejamento local. Ele deve ser ignorado apenas via `.git/info/exclude`.
2. Mensagens de commit, trailers Git (`Co-authored-by:`, `Generated-by:`, etc.), títulos e descrições de PR **não** podem conter referência ou co-participação de IA, ferramentas ou modelos. Commits são técnicos e diretos (ex.: `feat(checkin): enforce R10 validation order`).
3. Antes de cada commit: conferir `git status`, `git diff --cached` e a mensagem. Relatórios em `evaluations/` já commitados **nunca** são editados — reprovação gera um novo arquivo (`eval-02.md`, `eval-03.md`, ...).
