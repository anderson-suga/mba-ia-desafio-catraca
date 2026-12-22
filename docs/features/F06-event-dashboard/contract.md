# F06 — Contrato de Verificação (`event-dashboard`)

## Pré-requisitos

- Waves 0–2 concluídas na `main`.

## Itens de verificação

| Item | Verificação | Cobre |
|---|---|---|
| `CT-F06-01` | Painel exibe corretamente os 6 números (`Confirmados`, `Pendentes`, `Check-ins`, `Vagas disponíveis`, `Receita`, `Estornados`) somando compras web e API. | `AC-F06-01`, `XF-09` |
| `CT-F06-02` | Compras feitas antes e depois de alterar preço (ex.: 2× R$ 100 + 1× R$ 150) mostram Receita `R$ 350,00`; `declined`/`pending`/`cancelled`/`refunded` não entram na receita. | `AC-F06-02`, `XF-09` |
| `CT-F06-03` | Ingresso `confirmed` com `checked_in = true` continua contado em `Confirmados` e soma `1` em `Check-ins`. | `AC-F06-01` |
| `CT-F06-04` | Em evento cancelado, `Vagas disponíveis = 0`, `Confirmados = 0`, `Pendentes = 0`, `Check-ins = 0`, `Receita = R$ 0,00` e `Estornados` conta os anteriormente confirmados. | `AC-F06-01`, `XF-08` |
| `CT-F06-05` | Org B, participante e visitante recebem bloqueio sem dados ao acessar `/api/organizer/events/:id/dashboard` de evento de A. | `AC-F06-03`, `XF-08` |

## Mapeamento de critérios

| Critério | Itens que cobrem |
|---|---|
| `AC-F06-01` | `CT-F06-01`, `CT-F06-03`, `CT-F06-04` |
| `AC-F06-02` | `CT-F06-02` |
| `AC-F06-03` | `CT-F06-05` |
| `XF-08` | `CT-F06-04`, `CT-F06-05` |
| `XF-09` | `CT-F06-01`, `CT-F06-02` |
