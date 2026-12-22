# F02 — Plano de Implementação (`events-management`)

Etapas ordenadas de implementação. F01 deve estar entregue antes do início.

## Etapas

1. **Helper `assertEventOwner` + validação Zod.** Centralizar a checagem de ownership (retorna `404` sem vazar dados) e os schemas de criação/edição (`name`, `location`, `startsAt > now()`, `capacity >= 1` inteiro, `priceCents > 0`; redução de `capacity` respeita `pending + confirmed`).
2. **Rotas CRUD e publish.** Implementar `GET /api/organizer/events`, `POST /api/organizer/events`, `GET /api/organizer/events/:id`, `PATCH /api/organizer/events/:id` (`FOR UPDATE`, bloqueio de `cancelled`) e `POST /api/organizer/events/:id/publish` (`draft → published`).
3. **UI lista/criar/editar/publicar.** Páginas `/organizer` e `/organizer/events/:id`, com conversão de preço reais → `priceCents` e slots reservados `CheckInSlot`, `CancelEventSlot`, `DashboardSlot`.
4. **Testes.** Data no passado (create/edit), ownership R13 e lotação vs ocupadas R03.

## Testes a escrever

- Criar evento com `startsAt` no passado é rejeitado (`422`); editar para data no passado também é rejeitado (`422`).
- Evento criado nasce `draft`; não aparece na listagem pública nem aceita compra até `POST .../publish`.
- Reduzir `capacity` abaixo de `pending + confirmed` é rejeitado (`409`/`422`); aumentar/igualar é aceito; mudar preço mantém `price_cents` de tickets existentes inalterado.
- Evento tem URL própria `/organizer/events/:id` com controles de edição e publicação.
- Org B não vê evento de A na lista nem acessa `/organizer/events/:id` ou `GET/PATCH /api/organizer/events/:id` sem receber bloqueio sem dados; participante e visitante também são bloqueados.
- Com ingressos `pending + confirmed` criados em F03, tentativa de reduzir lotação abaixo desse total é rejeitada (XF-03).
