# Catraca

Venda de ingressos para eventos pequenos (shows em bar, workshops, meetups). Monorepo com API Fastify + SPA React, PostgreSQL e gateway de pagamento simulado.

## Como rodar

Pré-requisitos: Linux/macOS (no Windows, WSL), Docker com Docker Compose, Node.js LTS.

```bash
npm run up       # sobe tudo (build + Postgres + API/web + seed)
npm run down     # derruba tudo que a subida iniciou
npm run gates    # typecheck + build + testes automatizados
```

Em um clone limpo, `npm run up` deixa o produto acessível com a seed carregada, sem nenhum outro passo.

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
| PRD (features, waves, ACs, XFs) | [`docs/prd.md`](docs/prd.md) |
| Spec / plano / contrato de cada feature | [`docs/features/`](docs/features/) |
| Relatórios de avaliação | `docs/features/<ID>-<slug>/evaluations/` |
| Estado do projeto | [`docs/state.json`](docs/state.json) |
| Guia do agente | [`AGENTS.md`](AGENTS.md) |
| PRs da wave paralela (F04–F07) | *(atualizado na entrega final)* |

## Decisões

- **Stack:** monorepo `npm workspaces` com Fastify + TypeScript + Zod no backend, React + Vite (SPA) no frontend e PostgreSQL 17. API e bundle estático no mesmo container (`node:24-alpine`), em `http://localhost:3000` — sem CORS e com uma única porta exposta (o banco não publica porta no host).
- **R07 sob concorrência:** toda compra abre transação `READ COMMITTED`, faz `SELECT ... FROM events WHERE id = $1 FOR UPDATE` e conta `pending + confirmed` antes de inserir o ingresso. Isso serializa as compras do mesmo evento e impede overselling. Há teste automatizado com rajada de 30 compras em evento de lotação 5 (espera-se exatamente `5 × 202` e `25 × 409`), em duas rodadas.
- **Resposta assíncrona do gateway:** a compra grava `tickets` (`pending`) e um job em `payment_jobs` com `resolve_at = now() + atraso` e responde imediatamente. Um worker em processo varre a cada 250 ms usando o relógio do Postgres e atualiza o ingresso com `UPDATE ... WHERE status = 'pending'` — barreira que impede resposta tardia de sobrescrever cancelamento. O cancelamento do evento é síncrono na mesma transação (evento → ingressos → fechamento dos jobs) e, portanto, sempre vence o gateway.
- **Avaliação isolada:** cada feature é avaliada por um agente de contexto separado do implementador, contra o contrato da feature. Cada avaliação gera um relatório novo e imutável; reprovação gera outro relatório, nunca edição do anterior.

## Estrutura

```
apps/api      Fastify + migrations SQL + worker de pagamento
apps/web      SPA React (Vite)
packages/shared  Tipos e constantes compartilhados
scripts       up.mjs, down.mjs, gates.mjs
docs          prd.md, state.json, features/
```
