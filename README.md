# Catraca

Venda de ingressos para eventos pequenos (shows em bar, workshops, meetups). Monorepo com API Fastify + SPA React, PostgreSQL e gateway de pagamento simulado.

## Como rodar

Pré-requisitos: Linux/macOS (no Windows, WSL), Docker com Docker Compose, Node.js LTS.

```bash
npm run up       # sobe tudo (build + Postgres + API/web + seed)
npm run down     # derruba tudo que a subida iniciou
npm run gates    # typecheck + build + testes automatizados
```

Em um clone limpo, `npm run up` deixa o produto acessível com a seed carregada, sem nenhum outro passo (não é necessário criar `.env`; o `docker-compose.yml` já define os valores padrão). Depois de `npm run down`, subir de novo funciona sem erro, inclusive na seed. Se quiser limpar os dados locais de teste entre execuções, use `docker compose -p catraca down -v` para remover o volume `pgdata`.

## Endereços

| | URL |
|---|---|
| Produto (`$WEB`) | http://localhost:3000 |
| API de parceiros (`$API`) | http://localhost:3000 |

## Credenciais

| Papel | E-mail | Senha |
|---|---|---|
| Organizador A | `orga@catraca.dev` | `OrgA@123` |
| Organizador B | `orgb@catraca.dev` | `OrgB@123` |
| Participante (seed) | `participante@catraca.dev` | `Part@123` |

Chave da API de parceiros (`X-Api-Key`): `catraca-partner-dev-key-2026`

Organizadores não se cadastram pelo produto — vêm da seed. Participantes criam conta pela interface.

## API de parceiros

```bash
# Eventos à venda
curl -s -H "X-Api-Key: catraca-partner-dev-key-2026" \
  http://localhost:3000/api/partner/events

# Compra (1 ingresso; cartão de 16 dígitos)
curl -s -X POST "http://localhost:3000/api/partner/events/$E1/purchases" \
  -H "X-Api-Key: catraca-partner-dev-key-2026" \
  -H "Content-Type: application/json" \
  -d '{"buyerEmail":"ana@example.com","cardNumber":"4000000000000001"}'

# Consulta de ingresso (qualquer canal)
curl -s -H "X-Api-Key: catraca-partner-dev-key-2026" \
  "http://localhost:3000/api/partner/tickets/$T1"
```

Ordem de erros da compra: `401 unauthorized` → `422 invalid_request` → `404 event_not_available` → `409 sold_out` → `202` com `{ ticketId, code, status: "pending" }`.

### Gateway simulado (modo padrão)

| Final do cartão | Resultado | Atraso |
|---|---|---|
| `0001` | aprovado | 2–5 s |
| `0002` | recusado | 2–5 s |
| `0003` | aprovado | 30–40 s |
| `0004` | recusado | 30–40 s |
| outro | recusado | 2–5 s |

## Mapa dos artefatos

| Artefato | Onde está |
|---|---|
| PRD (features, waves, ACs, XFs, R01–R13) | [`docs/prd.md`](docs/prd.md) |
| Spec / plano / contrato de cada feature | [`docs/features/`](docs/features/) — `F01-auth-rbac`, `F02-events-management`, `F03-storefront-purchase`, `F04-checkin`, `F05-cancellation`, `F06-event-dashboard`, `F07-partner-api` |
| Relatórios de avaliação (imutáveis) | `docs/features/<ID>-<slug>/evaluations/` |
| Estado do projeto | [`docs/state.json`](docs/state.json) |
| Guia do agente | [`AGENTS.md`](AGENTS.md) |

### PRs (wave paralela e sequenciais)

| Feature | PR | Branch |
|---|---|---|
| F01 auth-rbac | [#1](https://github.com/anderson-suga/mba-ia-desafio-catraca/pull/1) | `feat/f01-auth-rbac` |
| F02 events-management | [#2](https://github.com/anderson-suga/mba-ia-desafio-catraca/pull/2) | `feat/f02-events-management` |
| F03 storefront-purchase | [#3](https://github.com/anderson-suga/mba-ia-desafio-catraca/pull/3) | `feat/f03-storefront-purchase` |
| **F04 checkin (wave paralela)** | [#4](https://github.com/anderson-suga/mba-ia-desafio-catraca/pull/4) | `feat/f04-checkin` |
| **F05 cancellation (wave paralela)** | [#7](https://github.com/anderson-suga/mba-ia-desafio-catraca/pull/7) | `feat/f05-cancellation` |
| **F06 event-dashboard (wave paralela)** | [#5](https://github.com/anderson-suga/mba-ia-desafio-catraca/pull/5) | `feat/f06-event-dashboard` |
| **F07 partner-api (wave paralela)** | [#6](https://github.com/anderson-suga/mba-ia-desafio-catraca/pull/6) | `feat/f07-partner-api` |

Os PRs #4–#7 foram implementados ao mesmo tempo em worktrees separados; o primeiro commit de cada um é anterior ao último commit dos demais.

## Decisões

- **Stack:** monorepo `npm workspaces` com Fastify + TypeScript + Zod no backend, React + Vite (SPA) no frontend e PostgreSQL 17. API e bundle estático no mesmo container (`node:24-alpine`), em `http://localhost:3000` — sem CORS e com uma única porta exposta (o banco não publica porta no host). Migrations em SQL numerado e append-only, aplicadas no boot da API.
- **R07 sob concorrência:** toda compra abre transação `READ COMMITTED`, faz `SELECT ... FROM events WHERE id = $1 FOR UPDATE` e conta `pending + confirmed` antes de inserir o ingresso — serializando as compras do mesmo evento e impedindo overselling. Há teste automatizado com rajada de 30 compras em evento de lotação 5 (exatamente `5 × 202` e `25 × 409`), em duas rodadas, além da verificação manual na validação final.
- **Resposta assíncrona do gateway:** a compra grava `tickets` (`pending`) e um job em `payment_jobs` com `resolve_at = now() + atraso` e responde imediatamente. Um worker em processo varre a cada 250 ms usando o relógio do Postgres e atualiza o ingresso com `UPDATE ... WHERE status = 'pending'` — barreira que impede resposta tardia de sobrescrever cancelamento. O cancelamento do evento é síncrono na mesma transação (evento → ingressos → fechamento dos jobs) e, portanto, sempre vence o gateway: `confirmed → refunded`, `pending → cancelled`, em milissegundos (bem abaixo de 10 s).
- **Avaliação isolada:** cada feature foi avaliada por um agente de contexto separado do implementador, contra o contrato da feature, com o produto rodando de verdade (HTTP, SQL, rajadas e corridas de gateway). Cada avaliação gerou um relatório novo e imutável em `docs/features/<ID>-<slug>/evaluations/` (1 commit por relatório). Na F02 o `eval-01` aprovou todos os itens do contrato e registrou uma falha intermitente no `tests/smoke.test.ts` (alfabeto do código com `8`), corrigida em `9d00d6d`. Na F07 o `eval-01` aprovou 6/6 e apontou uma melhoria de precedência para JSON malformado sem `X-Api-Key`, corrigida em `71689ab` e revalidada em relatório novo (`2026-12-22-eval-02.md`), mantendo `eval-01.md` intacto. Todos os relatórios mais recentes aprovam 100% dos itens.

## Estrutura

```
apps/api        Fastify + migrations SQL + worker de pagamento
apps/web        SPA React (Vite)
packages/shared Tipos e constantes compartilhados
scripts         up.mjs, down.mjs, gates.mjs
docs            prd.md, state.json, features/
```
