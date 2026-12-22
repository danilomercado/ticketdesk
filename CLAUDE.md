# TicketDesk

Gestor de incidencias con tres roles (Cliente carga, Técnico resuelve, Admin supervisa). Proyecto de portfolio de Danilo para entrevistas técnicas de Angular: tiene que funcionar de punta a punta y poder explicarse en 5 minutos. Consigna completa en `docs/consigna.md`.

## Stack
- Front: Angular 22 standalone, zoneless, `OnPush`, TypeScript estricto, SCSS propio (sin librería de componentes), `@lucide/angular`, fuentes con `@fontsource`.
- Back: .NET 10, ASP.NET Core Web API con controllers, EF Core 10, SQL Server 2022 (Docker en local).
- Tests: runner de `ng test` (Vitest) en `web`; xUnit + WebApplicationFactory + Testcontainers en `api`.
- CI: GitHub Actions (`.github/workflows/ci.yml`).

## Comandos
- Base local: `docker compose up -d db`
- API: `cd api && dotnet run --project TicketDesk.Api` · tests: `dotnet test` · formato: `dotnet format --verify-no-changes`
- Migraciones: `cd api && dotnet ef migrations add <Nombre> -p TicketDesk.Api` y `dotnet ef database update -p TicketDesk.Api`
- Web: `cd web && npm ci && npm start` (usa `proxy.conf.json` hacia la API) · tests: `npm test` · lint: `npm run lint` · build: `npm run build`
- Auditoría: `npm audit` / `dotnet list package --vulnerable`

## Estructura
- `api/TicketDesk.Api`: Controllers, Data, Entities, Dtos, Services, Auth (carpetas por capa, como la consigna).
- `web/src/app`: `core/` (auth, layout, http), `shared/` (piezas reutilizables), `features/` (una carpeta por pantalla).
- `design/`: prototipo estático, fuente visual. `DESIGN.md`: reglas visuales. `docs/arquitectura.md`: modelo, endpoints, permisos, seguridad.

## Convenciones
- Antes de diseñar una pantalla, abrí su HTML en `design/` y reproducilo con componentes Angular; los tokens salen del `:root` de `design/app.css`.
- Estado de pantalla con signals; HTTP con `HttpClient` + RxJS; `toSignal` para mostrar resultados. Formularios: Reactive Forms (no Signal Forms).
- Componentes con `input()`/`output()`, control flow `@if/@for` con `track`, `inject()` para DI.
- Mapa único de estados y prioridades en `web/src/app/shared/ticket-meta.ts` y enums espejo en `api/Entities`.
- Errores de la API como ProblemDetails; el `error.interceptor` los traduce a mensajes y manda al login ante 401.
- Paginación siempre en el servidor (`pageSize` máx 50).

## Flujo de trabajo
- Seguí `PLAN.md`. Cada tarea: 1 a 3 archivos y como máximo unas 300 líneas cambiadas (sin contar tests, migraciones autogeneradas ni lockfiles). Si va a pasar de eso, frená antes de empezar y proponé cómo partirla.
- Una tarea no está terminada sin sus tests (caso feliz y casos que fallan) y con tests, linter y build en verde. Lo que no se pudo probar se dice. Al cerrarla, actualizá su estado en `PLAN.md`.
- **Una tarea** ("hacé T1.2"): rama `feat/T1.2-<tema>`; implementá, probá, informá y frená.
- **Un lote** ("hacé T2.1 a T2.5"): una sola rama `feat/lote-N-<tema>`, un commit local por tarea (`T2.1: <qué hace>`), sin push. Cortá el lote si una tarea falla dos veces, necesita una decisión que no está en el plan, pasa las 300 líneas o toca algo fuera del plan.
- Al cerrar cada tarea (también dentro de un lote), el informe explica el código: qué hace cada archivo, el recorrido paso a paso con `archivo:línea` y por qué se hizo así. Un resumen de resultados no alcanza.
- Agentes: `miqueas` (Sonnet) implementa y `agus` (Opus) audita; el orquestador no escribe código de la tarea. Definiciones en `.claude/agents/`.
- Confirmá la rama con `git branch --show-current` antes de tocar código. No cambies decisiones de `docs/arquitectura.md` ni sumes librerías sin preguntar. Fuera de lotes no hagas commits; push y merge los hace Danilo.

## Seguridad propia de este proyecto
- Access token solo en memoria (signal); refresh en cookie `HttpOnly; Secure; SameSite=Strict`. Nunca `localStorage`.
- Un Cliente solo ve y toca sus tickets: el filtro va en el servicio del back, nunca solo en el front. Ticket ajeno → 404.
- El guard del front no protege datos; cada endpoint lleva su `[Authorize]` y su chequeo de propiedad.
- Comentarios y descripciones se muestran con interpolación; prohibido `[innerHTML]` con datos del usuario.
- Si un cambio toca auth, permisos o datos personales, avisá antes de empezar y explicá los riesgos al terminar.

## Identidad visual
- Ver `DESIGN.md`. Resumen: herramienta de soporte tipo bandeja (vistas, lista densa y ticket abierto al costado). Neutros claros, tinta `#17191e`, acento `#2f55d4` solo para foco y selección, rojo `#b4232a` solo para vencido/crítico. IBM Plex Sans + IBM Plex Mono (ids, códigos, tiempos). Firma: tiempo sin respuesta contra el plazo de la prioridad.
- Estado y prioridad siempre con texto, nunca solo color. Base 1920×1080; verificar cada pantalla en 390, 768, 1280 y 1920 px sin scroll horizontal.
- El diseño es cerrado: cada pantalla se implementa igual a `design/screens/<pantalla>-1920|1280|768|390.png`. Medidas, colores y textos exactos se sacan del HTML/CSS de `design/`. No inventar componentes ni cambiar textos; si algo no está en el diseño, preguntar.

## Errores frecuentes
- (vacío)
