# F04 — Contrato de Verificação (`checkin`)

## Pré-requisitos

- Waves 0–2 concluídas na `main`.

## Itens de verificação

| Item | Verificação | Cobre |
|---|---|---|
| `CT-F04-01` | Código válido `confirmed` (web ou API) retorna e exibe `Entrada liberada`; repetir o mesmo código retorna `Ingresso já utilizado`. | `AC-F04-01`, `XF-05` |
| `CT-F04-02` | Código `pending`, `declined`, `cancelled` ou `refunded` em evento ativo retorna `Ingresso não confirmado`. | `AC-F04-01`, `XF-05` |
| `CT-F04-03` | Código inexistente (`ZZZZZZZZ`) ou válido de outro evento retorna `Ingresso inválido para este evento`. | `AC-F04-02`, `XF-05` |
| `CT-F04-04` | Em evento cancelado, código válido do evento exibe `Evento cancelado` (ou a área já exibe `Evento cancelado`); código inexistente/outro evento continua priorizado se o campo estiver aberto. | `AC-F04-01` |
| `CT-F04-05` | Após check-in, `tickets.status` permanece `confirmed` e `checked_in = true`. | `AC-F04-03` |
| `CT-F04-06` | Org B, participante e visitante são bloqueados em `POST /api/organizer/events/:id/check-in` de evento de A. | `XF-04` |

## Mapeamento de critérios

| Critério | Itens que cobrem |
|---|---|
| `AC-F04-01` | `CT-F04-01`, `CT-F04-02`, `CT-F04-04` |
| `AC-F04-02` | `CT-F04-03` |
| `AC-F04-03` | `CT-F04-05` |
| `XF-04` | `CT-F04-06` |
| `XF-05` | `CT-F04-01`, `CT-F04-02`, `CT-F04-03` |
