# F01 — Plano de Implementação (`auth-rbac`)

Etapas ordenadas de implementação. Cada etapa deixa o repositório em estado testável antes de avançar.

## Etapas

1. **Helpers `scrypt` e sessão opaca.** Implementar `apps/api/src/lib/password.ts` (hash `scrypt` com verificação via `timingSafeEqual`) e o gerenciamento de sessão opaca: geração de token aleatório, persistência de `SHA-256(token)` na tabela `sessions` e leitura/invalidação de sessão.
2. **Endpoints `/api/auth/*`.** Implementar `POST /api/auth/register` (somente `participant`, e-mail único case-insensitive, nunca aceita `role` do body), `POST /api/auth/login` (cookie `HttpOnly; SameSite=Lax; Path=/`), `POST /api/auth/logout` e `GET /api/auth/me` (`Cache-Control: no-store`).
3. **Middlewares RBAC.** Exportar `requireAuth`, `requireParticipant` e `requireOrganizer`, com bloqueio `401`/`403` para `/api/organizer/*` conforme o papel.
4. **UI login/registro/guard.** Páginas `/login` e `/register`, cabeçalho com entrar/sair e proteção de rotas `/organizer/*` e `/my-tickets`.
5. **Testes de integração.** Cobrir registro, login seed, logout, bloqueio de role e `Cache-Control: no-store`.

## Testes a escrever

- Registro cria participante, login autentica e `GET /api/auth/me` persiste após reload.
- `POST /api/auth/logout` invalida a sessão (próximo `me` retorna `401`).
- Login funciona para Org A, Org B e Participante da seed.
- Tentativa de enviar `role: "organizer"` no registro cria `participant` ou é rejeitada; não existe tela de cadastro de organizador.
- Visitante (`401`) e participante (`403`) são bloqueados em `/api/organizer/*` e não acessam a área de organizador pela UI.
- Cookie de sessão tem `HttpOnly`; respostas `/api/auth/*` retornam `Cache-Control: no-store`.
