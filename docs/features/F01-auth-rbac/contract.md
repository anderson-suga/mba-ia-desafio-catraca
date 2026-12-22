# F01 — Contrato de Verificação (`auth-rbac`)

## Pré-requisitos

- Ambiente subido com seed carregada (Org A, Org B, Participante).

## Itens de verificação

| Item | Verificação | Cobre |
|---|---|---|
| `CT-F01-01` | `POST /api/auth/register` cria participante, faz login e `GET /api/auth/me` persiste após reload; `POST /api/auth/logout` invalida sessão (`401`). | `AC-F01-01` |
| `CT-F01-02` | Login funciona para Org A, Org B e Participante da seed; tentativa de enviar `role: "organizer"` no registro cria `participant` ou é rejeitada; não existe tela de cadastro de organizador. | `AC-F01-02` |
| `CT-F01-03` | Visitante (`401`) e participante (`403`) são bloqueados em `/api/organizer/*` e não acessam área de organizador pela UI. | `AC-F01-03` |
| `CT-F01-04` | Cookie de sessão tem `HttpOnly` e respostas `/api/auth/*` retornam `Cache-Control: no-store`. | `AC-F01-01`, `AC-F01-03` |

## Mapeamento de critérios

| Critério | Itens que cobrem |
|---|---|
| `AC-F01-01` | `CT-F01-01`, `CT-F01-04` |
| `AC-F01-02` | `CT-F01-02` |
| `AC-F01-03` | `CT-F01-03`, `CT-F01-04` |

Nenhum critério cross-feature é coberto exclusivamente por esta feature; os XFs com participação de F01 (`XF-01`, `XF-02`, `XF-04`, `XF-06`, `XF-08`) são exercitados nos contratos de F02, F03, F04, F05 e F06.
