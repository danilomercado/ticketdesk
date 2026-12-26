# Arquitectura y decisiones

Recomendación de la etapa de planificación. Lo que acá está decidido, el ejecutor no lo cambia sin preguntar.

## 1. Stack

| Parte | Elección | Por qué |
|---|---|---|
| Front | Angular 22 (standalone, zoneless, `OnPush`), TypeScript estricto, SCSS | Lo pide la técnica. Zoneless es el default desde v21. |
| Estilos | SCSS propio con los tokens de `design/app.css`. Sin librería de componentes | El proyecto tiene que mostrar Angular, no Angular Material. |
| Fuentes | `@fontsource/ibm-plex-sans` y `@fontsource/ibm-plex-mono` (self-host) | Sin pedir a Google en runtime. |
| Íconos | `@lucide/angular` | Mismo set que el prototipo. |
| Tests front | El runner que trae `ng new` (Vitest desde v21) | Lo estándar del CLI. |
| Lint | angular-eslint + Prettier | Calidad por herramienta, no por memoria. |
| Back | .NET 10 (LTS), ASP.NET Core Web API con controllers | Lo que Danilo ya usa en AlaskNet. |
| Datos | EF Core 10 + SQL Server 2022 (Docker en local) | Lo pide la consigna. |
| Tests back | xUnit + `WebApplicationFactory` + Testcontainers (SQL Server) | Integración contra el motor real, sin diferencias de proveedor. |
| CI | GitHub Actions: lint, build y tests de `web` y `api` en cada push | |

Cambio respecto del stack por defecto (React): la consigna es justamente practicar Angular para entrevistas.

## 2. Estructura

```
ticketdesk/
  api/
    TicketDesk.Api/
      Controllers/   AuthController, TicketsController, CommentsController, UsersController, SystemsController, DashboardController
      Data/          AppDbContext, Configurations/, Migrations/, Seed.cs
      Entities/      User, Ticket, Comment, TicketStatusChange, AffectedSystem, RefreshToken
      Dtos/          request/response por feature
      Services/      TicketService, AuthService, UserService, TokenService
      Auth/          políticas y helpers de usuario actual
    TicketDesk.Api.Tests/
  web/
    src/app/
      core/          auth, guards, interceptors, layout (shell), http (error handling)
      shared/        ticket-meta, ticket-views, ticket-badges, wait-time, paginator, option-menu, confirm-dialog, toast
      features/      auth/login, tickets/(list, detail, form, tickets.service), admin/(dashboard, users)
      app.routes.ts, app.config.ts
    src/styles/      _tokens.scss, _base.scss, componentes globales
  design/            prototipo estático (fuente visual)
  docs/
```

API en un solo proyecto con carpetas por capa (la de la consigna): es un CRUD chico y es la estructura que Danilo explica de memoria. Sin repositorios genéricos sobre EF Core ni interfaces de una sola implementación.

## 3. Modelo de datos

- **User**: Id, Name (2–80), Email (único), PasswordHash, Role (`Cliente | Tecnico | Admin`), Company (nullable, obligatorio si es Cliente), IsActive, CreatedAt, LastLoginAt.
- **AffectedSystem**: Id, Code (único, 2–6 mayúsculas, ej. `FACT`), Name, IsActive. Se carga por seed; su ABM queda para después.
- **Ticket**: Id, Title (8–120), Description (20–4000), Priority (`Baja | Media | Alta | Critica`), Status (`Abierto | EnProgreso | EnEspera | Resuelto | Cerrado`), SystemId (FK), CreatedById (FK), AssignedToId (FK, nullable, solo Técnico o Admin), CreatedAt, UpdatedAt, LastClientReplyAt (nullable: última respuesta pública de un técnico; alimenta "sin respuesta al cliente"), FirstResponseAt (nullable, para la mediana del tablero), RowVersion (concurrencia optimista).
- **Comment**: Id, TicketId (FK, cascade), AuthorId (FK), Body (1–2000), IsInternal (nota interna: solo la ven Técnico y Admin), CreatedAt.
- **Plazo de respuesta (SLA)**: constante por prioridad en el servicio, no tabla: Crítica 1 h, Alta 2 h, Media 1 día, Baja 3 días. El reloj cuenta desde la última respuesta pública de un técnico (`LastClientReplyAt`) o, si nunca hubo, desde la creación; cada respuesta pública lo reinicia y sigue corriendo mientras el ticket esté activo (Abierto, En progreso o En espera). Vencido = activo y con el plazo cumplido.
- **TicketStatusChange**: Id, TicketId, From, To, ChangedById, ChangedAt. Alimenta el recorrido del estado y la actividad del detalle.
- **RefreshToken**: Id, UserId, TokenHash, ExpiresAt, RevokedAt, ReplacedById.

Índices: Ticket(Status, Priority), Ticket(CreatedById), Ticket(AssignedToId), Ticket(SystemId). Baja de usuario = `IsActive = false` (no se borra, para no perder autoría).

Aislamiento: la base usa `READ_COMMITTED_SNAPSHOT` (una lectura ve el último dato confirmado y no espera a las escrituras, lo que evita deadlocks entre ambas). EF Core lo activa al crear la base con las migraciones; si se crea de otra forma, hay que verificarlo. Por eso, lo que se lee para decidir una escritura se protege aparte: `RowVersion`, UPDATE condicional, `UPDLOCK` o `sp_getapplock`. Los cambios de usuarios toman el lock `TicketDesk.Users` en exclusivo y el login en compartido: así un ingreso no se cruza con un restablecimiento, una baja o un cambio de rol, y los ingresos no se frenan entre sí.

## 4. Endpoints y permisos

| Método y ruta | Quién | Notas |
|---|---|---|
| `POST /api/auth/login` | Anónimo | Rate limit 5/min por IP. Devuelve access token y setea cookie de refresh. |
| `POST /api/auth/refresh` · `POST /api/auth/logout` | Con cookie | Rota el refresh; logout lo revoca. Rate limit del refresh: 30/min por IP. |
| `GET /api/auth/me` | Autenticado | |
| `GET /api/tickets` | Autenticado | Filtros `status, priority, systemId, q`, `view=all|mine|unassigned|overdue|waiting|resolved`, `page, pageSize (máx 50)`, `sort=urgency|newest`. Un Cliente solo recibe los suyos, lo fuerza el back. |
| `GET /api/tickets/counts` | Autenticado | Números de la barra lateral: activos, míos, sin asignar, vencidos, en espera, resueltos y activos por sistema (los sistemas activos, también con 0). Mismo filtro de propiedad que el listado; para un Cliente "míos" son sus activos. |
| `GET /api/tickets/{id}` | Dueño, Técnico, Admin | Cliente ajeno: 404 (no se revela que existe). |
| `POST /api/tickets` | Autenticado | Estado inicial siempre Abierto. Cliente no puede asignar. |
| `PUT /api/tickets/{id}` | Dueño (solo si está Abierto), Técnico, Admin | |
| `PATCH /api/tickets/{id}/status` | Técnico, Admin; Cliente solo Resuelto→Cerrado o Resuelto→Abierto | Transiciones válidas definidas en el servicio. |
| `PATCH /api/tickets/{id}/assignee` | Técnico, Admin | El asignado tiene que ser Técnico o Admin activo. |
| `DELETE /api/tickets/{id}` | Admin | Verifica en la base que siga siendo admin activo (403). |
| `GET/POST /api/tickets/{id}/comments` | Dueño, Técnico, Admin | |
| `GET /api/systems` | Autenticado | Solo activos. |
| `GET /api/users/assignable` | Técnico, Admin | Para el select de "Asignado a". |
| `GET/POST/PUT /api/users`, `DELETE /api/users/{id}` | Admin | DELETE desactiva. Un admin no puede desactivarse ni quitarse el rol a sí mismo. Siempre queda al menos un admin activo (409). Los 409 llevan `code` en el ProblemDetails: `duplicate_email` o `last_admin`. |
| `PUT /api/users/{id}/password` | Admin | Restablece la contraseña de otro usuario y revoca sus refresh tokens en la misma transacción. La propia: 400. |
| `GET /api/dashboard/summary` | Admin | `days` 7 o 30 (por defecto 30). Vencidos, sin asignar, mediana de primera respuesta, resueltos y reabiertos del período (tickets distintos), estado × sistema y carga por técnico. |

## 5. Seguridad

- **Auth**: JWT de acceso de 15 min guardado **en memoria** (un signal en `AuthService`), refresh token opaco de 7 días en cookie `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`, guardado hasheado y rotado en cada uso. Así no hay token en `localStorage` (un script inyectado no lo puede leer) y es un buen tema de entrevista.
- **Contraseñas**: `PasswordHasher<User>` de ASP.NET Core Identity (sin montar Identity entero). Mínimo 10 caracteres. Bloqueo de login por rate limiting.
- **Autorización**: políticas por rol en cada controller + chequeo de propiedad en el servicio (sin IDOR: un Cliente nunca lee ni edita un ticket ajeno). El guard del front solo esconde pantallas. El rol viaja en el JWT, así que una baja o un cambio de rol tarda hasta 15 min en notarse en tickets; el ABM de usuarios y el borrado de tickets no esperan: verifican en la base que quien llama siga siendo admin activo.
- **Entrada**: DataAnnotations en los DTOs, `[ApiController]` devuelve ProblemDetails 400. Enums validados. EF Core parametriza todo.
- **Config**: secretos (clave JWT, connection string) en user-secrets en local y variables de entorno en deploy. En dev no hay CORS: `proxy.conf.json` manda `/api` a la API (mismo origen, la cookie funciona). En prod, CORS solo con el origen exacto del front (`Cors:AllowedOrigin`; sin configurar no se permite ninguno, y si es inválido la API no arranca).
- **Headers**: CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'` y `Cache-Control: no-store` en `/api`. Cuerpo máximo de 64 KB (413). Los del front están en `web/public/_headers`, con `style-src 'unsafe-inline'` porque Angular inserta los estilos de cada componente. Sin stack traces fuera de Development.
- **Datos personales**: nombre, email y empresa. No van a logs. El listado de tickets devuelve solo nombre del autor y asignado, no emails.
- **XSS**: los comentarios se muestran con interpolación de Angular (escapa solo); prohibido `innerHTML` con datos del usuario.

## 6. Deploy (opcional, etapa de cierre)

Para el portfolio alcanza con correrlo local más capturas y un video corto. Si se publica:
- Front en Cloudflare Pages (gratis), API en Azure App Service, base en la [oferta gratuita de Azure SQL Database](https://learn.microsoft.com/en-us/azure/azure-sql/database/free-offer) (se pausa al agotar la cuota mensual). Verificar límites y precios del momento antes de deployar.
- Checklist: proxy de Cloudflare activo, SSL Full (strict), WAF managed rules, regla de rate limiting en `/api/auth/login`, base sin IP pública abierta, variables de entorno cargadas, usuario de demo con datos inventados.

## 7. Riesgos y decisiones abiertas

- **Cambio de orden respecto de la consigna**: el login (etapa 5 en la consigna) pasa a la fase 4 del plan, antes del listado real, porque la API exige token desde el día uno. Los conceptos de cada etapa se mantienen.
- **Refresh token en cookie** suma un endpoint y algo de complejidad frente a guardar el JWT en `localStorage`. Se eligió por seguridad y porque es pregunta segura en la técnica.
- **Testcontainers** necesita Docker en la máquina y en CI (los runners de GitHub lo tienen).
- **Estados y prioridades** los definí yo (la consigna no los fija): 5 estados y 4 prioridades.
- **ABM de sistemas afectados** queda fuera de la v1 (solo seed).
- **Signal Forms**: se usa Reactive Forms (lo que piden los sistemas en mantenimiento); Signal Forms queda como mención.
