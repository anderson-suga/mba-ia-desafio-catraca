# F07 — Contrato de Verificação (`partner-api`)

## Pré-requisitos

- Waves 0–2 concluídas na `main`.
- `PARTNER_API_KEY` configurada.

## Itens de verificação

| Item | Verificação | Cobre |
|---|---|---|
| `CT-F07-01` | Nas 3 rotas, sem `X-Api-Key` e com chave inválida, resposta é `401 {"error":"unauthorized"}`. | `AC-F07-01` |
| `CT-F07-02` | `GET /api/partner/events` retorna apenas `published` com os 5 campos exatos; eventos `draft` ou `cancelled` ficam fora. | `AC-F07-02`, `XF-10` |
| `CT-F07-03` | `POST .../purchases` com `cardNumber: "123"` ou e-mail inválido ou campo faltando retorna `422 {"error":"invalid_request"}` mesmo para evento inexistente/cancelado/esgotado; payload válido em evento inexistente/draft/cancelled retorna `404 {"error":"event_not_available"}`; sem vaga retorna `409 {"error":"sold_out"}`; válido com vaga retorna `202 { ticketId, code, status: "pending" }`. | `AC-F07-03`, `XF-10` |
| `CT-F07-04` | Em **duas rodadas** (2 eventos novos de lotação 5), 30 compras simultâneas via `xargs -P 30` retornam exatamente `5 × 202` e `25 × 409`. | `AC-F07-04` |
| `CT-F07-05` | `GET /api/partner/tickets/:ticketId` retorna ingresso comprado via **vitrine** e via **API** com `status` em inglês e `checkedIn` booleano; ID inexistente retorna `404 {"error":"ticket_not_found"}`. | `AC-F07-05`, `XF-11` |
| `CT-F07-06` | Compra via API ocupa vaga na vitrine (exibindo `Ingressos esgotados` quando zera) e entra no cálculo de `availableSeats`. | `XF-11` |

## Mapeamento de critérios

| Critério | Itens que cobrem |
|---|---|
| `AC-F07-01` | `CT-F07-01` |
| `AC-F07-02` | `CT-F07-02` |
| `AC-F07-03` | `CT-F07-03` |
| `AC-F07-04` | `CT-F07-04` |
| `AC-F07-05` | `CT-F07-05` |
| `XF-10` | `CT-F07-02`, `CT-F07-03` |
| `XF-11` | `CT-F07-05`, `CT-F07-06` |
