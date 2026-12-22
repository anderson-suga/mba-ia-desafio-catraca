# F05 — Contrato de Verificação (`cancellation`)

## Pré-requisitos

- Waves 0–2 concluídas na `main`.

## Itens de verificação

| Item | Verificação | Cobre |
|---|---|---|
| `CT-F05-01` | Cancelar evento `published` muda status para `cancelled`, remove da vitrine e bloqueia `PATCH` de edição e republicação. | `AC-F05-01`, `XF-06` |
| `CT-F05-02` | Em ≤10 s após cancelar, `confirmed` viram `refunded`, `pending` viram `cancelled` e `declined` permanecem `declined`; `availableSeats` passa a `0`. | `AC-F05-02`, `XF-07` |
| `CT-F05-03` | Ingresso `pending` com cartão lento (`0003`/`0004`) cancelado antes dos 30 s permanece `cancelled` após 45 s (e após tick do worker). | `AC-F05-03`, `XF-07` |
| `CT-F05-04` | Org B, participante e visitante não conseguem cancelar evento de A; tentar cancelar evento `draft` ou já `cancelled` é rejeitado. | `XF-06`, `AC-F05-01` |

## Mapeamento de critérios

| Critério | Itens que cobrem |
|---|---|
| `AC-F05-01` | `CT-F05-01`, `CT-F05-04` |
| `AC-F05-02` | `CT-F05-02` |
| `AC-F05-03` | `CT-F05-03` |
| `XF-06` | `CT-F05-01`, `CT-F05-04` |
| `XF-07` | `CT-F05-02`, `CT-F05-03` |
