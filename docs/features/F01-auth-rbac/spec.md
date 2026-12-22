# F01 — Autenticação e Controle de Acesso (`auth-rbac`)

## Visão

A feature implementa o ciclo de conta do participante (cadastro, login e logout), o login/logout dos organizadores fornecidos pela seed e o controle de acesso baseado em papéis (`RBAC`) para as rotas da área de organizador. A sessão é opaca: o cliente guarda um token aleatório em cookie `HttpOnly`, e o servidor persiste apenas o hash SHA-256 desse token.

## Módulos alvo

- `apps/api/src/modules/auth/*`
- `apps/api/src/lib/password.ts`
- `apps/web/src/features/auth/*`

## Rotas API

### `POST /api/auth/register`

Cria conta de **participante**.

- Campos aceitos no body: `name`, `email`, `password`.
- O e-mail é único, com comparação case-insensitive.
- A rota **nunca** aceita `role` vindo do body: mesmo que o cliente envie `role: "organizer"`, a conta criada é `participant` (ou o pedido é rejeitado).
- Não existe endpoint público de cadastro de organizador.

### `POST /api/auth/login`

- Valida a senha com `scrypt` + `timingSafeEqual`.
- Grava a sessão na tabela `sessions` armazenando `SHA-256(token)`.
- Seta cookie `HttpOnly; SameSite=Lax; Path=/`.

### `POST /api/auth/logout`

- Remove a sessão do banco e limpa o cookie.

### `GET /api/auth/me`

- Retorna `{ id, name, email, role }` ou `401`.
- Resposta com `Cache-Control: no-store`.

Todas as respostas de `/api/auth/*` retornam `Cache-Control: no-store`.

## Middlewares exportados

- `requireAuth` — exige sessão válida.
- `requireParticipant` — exige papel `participant`.
- `requireOrganizer` — exige papel `organizer`.

## UI

- Página `/login`.
- Página `/register`.
- Cabeçalho com ações de entrar/sair.
- Proteção de rotas `/organizer/*` e `/my-tickets`: visitante é redirecionado/bloqueado; participante não acessa área de organizador.

## Regras de domínio

- Visitante cria conta de participante (nome, e-mail, senha), realiza login e logout; a sessão persiste em reload via cookie `HttpOnly` (AC-F01-01).
- Organizadores A e B e o participante da seed conseguem fazer login (AC-F01-02).
- Não existe endpoint nem tela pública de cadastro de organizador (AC-F01-02).
- Visitante e participante não acessam área nem rotas `/api/organizer/*` (`401` para visitante, `403` para participante) (AC-F01-03, R13).
- O cookie de sessão é `HttpOnly` e as respostas de `/api/auth/*` trazem `Cache-Control: no-store`.

## Compatibilidade

Esta feature é pré-requisito de F02 (via `requireOrganizer` e `session.userId`) e de F03 (usuário autenticado para compra na vitrine e "Meus ingressos").
