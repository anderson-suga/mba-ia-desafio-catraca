# F03 — Contrato de Verificação (`storefront-purchase`)

## Pré-requisitos

- F01 e F02 entregues.
- Worker ativo no processo da API.

## Itens de verificação

| Item | Verificação | Cobre |
|---|---|---|
| `CT-F03-01` | Vitrine (`/` e `GET /api/events`) mostra só eventos `published` (exclui `draft`). | `AC-F03-01`, `XF-03` |
| `CT-F03-02` | Participante logado (F01) compra na vitrine: resposta imediata, ingresso nasce `pendente` em "Meus ingressos" e já reduz `availableSeats`. | `AC-F03-02`, `XF-02` |
| `CT-F03-03` | Cartão `0001` confirma em ≤5 s; `0002`/outros recusam em ≤5 s e liberam vaga; `0003`/`0004` ficam pendentes antes de 30 s e resolvem até 45 s; cartão inválido (`"123"`) é rejeitado antes de criar ticket. | `AC-F03-03` |
| `CT-F03-04` | Com `availableSeats === 0` (inclusive por ingressos `pending`), vitrine exibe `Ingressos esgotados` e API retorna `409 sold_out`. Rajada concorrente (30× para lotação 5) em 2+ eventos resulta em exatamente `5` aceitos e `25` recusados. | `AC-F03-04` |
| `CT-F03-05` | Cada compra gera `code` único; "Meus ingressos" exibe evento, status em PT-BR e código. Visitante não logado é redirecionado/bloqueado ao tentar comprar na vitrine. | `AC-F03-05`, `XF-02` |
| `CT-F03-06` | Com ingressos `pending + confirmed` criados em F03, tentativa de reduzir lotação em F02 abaixo desse total é rejeitada. | `XF-03` |

## Mapeamento de critérios

| Critério | Itens que cobrem |
|---|---|
| `AC-F03-01` | `CT-F03-01` |
| `AC-F03-02` | `CT-F03-02` |
| `AC-F03-03` | `CT-F03-03` |
| `AC-F03-04` | `CT-F03-04` |
| `AC-F03-05` | `CT-F03-05` |
| `XF-02` | `CT-F03-02`, `CT-F03-05` |
| `XF-03` | `CT-F03-01`, `CT-F03-06` |
