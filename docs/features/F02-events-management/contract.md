# F02 — Contrato de Verificação (`events-management`)

## Pré-requisitos

- F01 entregue.
- Ambiente subido com seed carregada.

## Itens de verificação

| Item | Verificação | Cobre |
|---|---|---|
| `CT-F02-01` | Criar evento com `startsAt` no passado é rejeitado (`422`); editar para data no passado também é rejeitado (`422`). | `AC-F02-01` |
| `CT-F02-02` | Evento criado nasce `draft`; não aparece na listagem pública nem aceita compra até `POST .../publish`. | `AC-F02-02` |
| `CT-F02-03` | Reduzir `capacity` abaixo de `pending + confirmed` é rejeitado (`409`/`422`); aumentar/igualar é aceito; mudar preço mantém `price_cents` de tickets existentes inalterado. | `AC-F02-03` |
| `CT-F02-04` | Evento tem URL própria `/organizer/events/:id` com controles de edição e publicação. | `AC-F02-04` |
| `CT-F02-05` | Org B não vê evento de A na lista nem acessa `/organizer/events/:id` ou `GET/PATCH /api/organizer/events/:id` sem receber bloqueio sem dados; participante e visitante também são bloqueados. | `AC-F02-05`, `XF-01` |

## Mapeamento de critérios

| Critério | Itens que cobrem |
|---|---|
| `AC-F02-01` | `CT-F02-01` |
| `AC-F02-02` | `CT-F02-02` |
| `AC-F02-03` | `CT-F02-03` |
| `AC-F02-04` | `CT-F02-04` |
| `AC-F02-05` | `CT-F02-05` |
| `XF-01` | `CT-F02-05` |
