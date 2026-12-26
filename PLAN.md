# Plan de TicketDesk

Fases chicas, cada tarea se revisa en minutos. Las decisiones están en `docs/arquitectura.md` y `DESIGN.md`; el ejecutor no las improvisa. Al lado de cada fase, la etapa de `docs/consigna.md` que cubre: antes de pasar de fase, Danilo tiene que poder explicar en voz alta los conceptos de esa etapa.

Estados: `pendiente` · `en curso` · `hecha`.

---

## Fase 0: Diseño ✅

### T0.1 Prototipo y sistema visual
- Objetivo: pantallas de login, listado, detalle, formulario, tablero, usuarios y estados, con tokens y reglas.
- Archivos: `design/*`, `DESIGN.md`, `PRODUCT.md`
- Estado: hecha

---

## Fase 1: Base y calidad

### T1.1 Proyecto API con calidad desde el día uno
- Objetivo: `api/TicketDesk.Api` (webapi con controllers, .NET 10) y `api/TicketDesk.Api.Tests` (xUnit) compilando, con `Nullable` y `TreatWarningsAsErrors` activos.
- Archivos: `api/TicketDesk.sln`, `api/Directory.Build.props`, `api/.editorconfig`, `api/global.json` (+ proyectos generados)
- Detalle: borrar el WeatherForecast de plantilla. Analizadores .NET en nivel `recommended`.
- Criterios de aceptación: `dotnet build`, `dotnet test` y `dotnet format --verify-no-changes` en verde.
- Tests: un test de humo que levanta `WebApplicationFactory` y pide `/health` → 200.
- Estado: hecha

### T1.2 Proyecto web con lint y estilos base
- Objetivo: `web/` creado con `ng new ticketdesk-web --style=scss --ssr=false` (Angular 22), angular-eslint, Prettier y las fuentes.
- Archivos: `web/angular.json`, `web/eslint.config.js`, `web/.prettierrc` (+ generados)
- Detalle: `strict: true`, componentes `OnPush` por defecto en el schematic. Instalar `@fontsource/ibm-plex-sans`, `@fontsource/ibm-plex-mono`, `@lucide/angular`.
- Criterios de aceptación: `npm run lint`, `npm test` y `npm run build` en verde.
- Tests: el spec por defecto de `App` adaptado.
- Estado: hecha

### T1.3 Base de datos local y CI
- Objetivo: SQL Server en Docker y GitHub Actions corriendo todo en cada push.
- Archivos: `docker-compose.yml`, `.github/workflows/ci.yml`, `.gitignore`
- Detalle: dos jobs (`api`: format, build, test; `web`: lint, test, build). La contraseña de SA sale de `.env` (no se commitea; dejar `.env.example`).
- Seguridad: nada de secretos en el YAML; en CI la base la levanta Testcontainers.
- Criterios de aceptación: el workflow pasa en verde en GitHub.
- Estado: hecha

---

## Fase 2: API (etapa 0)

### T2.1a Entidades, DbContext y migración
- Objetivo: modelo de `docs/arquitectura.md §3` (menos `RefreshToken`, que va en T2.3) con migración `Inicial`.
- Archivos: `Entities/*.cs`, `Data/AppDbContext.cs`, `Program.cs` (configuraciones en `Data/Configurations/` cuentan como un archivo por entidad, ok)
- Detalle: enums guardados como string. Unique en `User.Email` y `AffectedSystem.Code`. `RowVersion` en Ticket. Índices de §3. Cadena de conexión `ConnectionStrings:Default` desde user-secrets, nada en `appsettings`.
- Criterios de aceptación: `dotnet ef database update` crea la base.
- Tests: email duplicado falla por restricción; ticket sin sistema falla por FK (Testcontainers).
- Estado: hecha

### T2.1b Seed de demo
- Objetivo: datos iniciales para desarrollo.
- Archivos: `Data/Seed.cs`, `Program.cs`
- Detalle: 5 sistemas (FACT, RRHH, STK, PORT, TES) y 3 usuarios de demo (uno por rol) solo en Development, con contraseña desde user-secrets y `PasswordHasher`. Nada de `HasData` (no van datos en la migración).
- Criterios de aceptación: el seed corre una sola vez.
- Tests: correrlo dos veces no duplica; fuera de Development no corre.
- Estado: hecha

### T2.2 Login con JWT
- Objetivo: `POST /api/auth/login` y `GET /api/auth/me`.
- Archivos: `Controllers/AuthController.cs`, `Services/AuthService.cs`, `Services/TokenService.cs`
- Detalle: `PasswordHasher<User>`, JWT de 15 min con claims `sub`, `name`, `role`. Rate limiter fijo 5/min por IP en login. Usuario inactivo no entra. Mismo mensaje para email o clave incorrectos.
- Seguridad: clave JWT desde configuración (user-secrets), mínimo 32 bytes; falla al arrancar si falta.
- Criterios de aceptación: login correcto devuelve token; `/me` con token responde el usuario.
- Tests: login ok; clave incorrecta → 401; usuario inactivo → 401; 6.º intento en un minuto → 429; `/me` sin token → 401.
- Estado: hecha

### T2.3 Refresh token en cookie y logout
- Objetivo: `POST /api/auth/refresh` y `POST /api/auth/logout`.
- Archivos: `Controllers/AuthController.cs`, `Services/AuthService.cs`, `Entities/RefreshToken.cs`
- Detalle: token opaco aleatorio de 32 bytes, se guarda hasheado (SHA-256), 7 días, rotación en cada uso; reusar uno ya rotado revoca toda la cadena. Cookie `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`.
- Criterios de aceptación: con la cookie se obtiene un access token nuevo; tras logout, refresh → 401.
- Tests: refresh ok; refresh vencido → 401; refresh reusado → 401 y cadena revocada; logout revoca.
- Estado: hecha

### T2.4 Listado de tickets paginado
- Objetivo: `GET /api/tickets` con filtros, orden y paginación en servidor.
- Archivos: `Controllers/TicketsController.cs`, `Services/TicketService.cs`, `Dtos/TicketDtos.cs`
- Detalle: filtros `status` (uno o varios), `priority`, `systemId`, `q` (título, id o empresa), `view` (`all`, `mine`, `unassigned`, `overdue`, `waiting`, `resolved`), igual que las vistas de la bandeja. Orden por defecto: más urgentes primero (vencidos, después por fracción del plazo consumida). Cada ítem trae `waitingMinutes` y `slaMinutes` para la barrita de tiempo. `pageSize` 1–50 (default 10). Respuesta `{ items, page, pageSize, total }`. Proyección a DTO con `Select`, sin N+1.
- Seguridad: si el rol es Cliente se filtra por `CreatedById` en el servicio, ignore lo que pida.
- Tests: Cliente solo recibe los suyos; filtros combinados; `pageSize=500` → 400; `q` con comillas no rompe.
- Estado: hecha

### T2.5 Detalle, alta y edición de ticket
- Objetivo: `GET /api/tickets/{id}`, `POST`, `PUT`.
- Archivos: `Controllers/TicketsController.cs`, `Services/TicketService.cs`, `Dtos/TicketDtos.cs`
- Detalle: alta siempre en Abierto; registra el primer `TicketStatusChange`. Detalle incluye historial de estados. Edición con `RowVersion` (conflicto → 409).
- Seguridad: Cliente ajeno → 404. Cliente no puede asignar ni editar si el ticket no está Abierto (403).
- Tests: alta válida; título corto → 400; sistema inexistente → 400; Cliente lee ajeno → 404; Cliente edita en progreso → 403; edición con RowVersion vieja → 409.
- Estado: hecha

### T2.6 Estado, asignación y baja
- Objetivo: `PATCH /status`, `PATCH /assignee`, `DELETE`.
- Archivos: `Controllers/TicketsController.cs`, `Services/TicketService.cs`
- Detalle: tabla de transiciones válidas en el servicio, para Técnico y Admin: Abierto → En progreso, En espera o Resuelto; En progreso → En espera o Resuelto; En espera → En progreso o Resuelto; Resuelto → Cerrado o Abierto; Cerrado es final. Cliente solo Resuelto→Cerrado o Resuelto→Abierto. Asignado debe ser Técnico/Admin activo. Cada cambio de estado crea `TicketStatusChange`.
- Tests: transición válida; inválida → 400; Cliente intenta En progreso → 403; asignar a un Cliente → 400; Técnico borra → 403; Admin borra → 204.
- Estado: hecha

### T2.7 Comentarios
- Objetivo: `GET/POST /api/tickets/{id}/comments`.
- Archivos: `Controllers/CommentsController.cs`, `Services/TicketService.cs`, `Dtos/CommentDtos.cs`
- Detalle: autor y fecha los pone el servidor. Body 1–2000. Orden cronológico. `isInternal` solo lo pueden mandar Técnico/Admin; una respuesta pública de técnico actualiza `LastClientReplyAt` (y `FirstResponseAt` si es la primera). Una nota interna no toca el ticket (ni `UpdatedAt` ni el reloj), para que el Cliente no note actividad interna. Un ticket Cerrado no admite comentarios nuevos (409). El GET devuelve la conversación entera: es la excepción a la regla de paginar.
- Seguridad: el Cliente nunca recibe notas internas (filtrar en la consulta, no en el front).
- Tests: comentar ok; vacío → 400; Cliente en ticket ajeno → 404; Cliente manda `isInternal=true` → 403; Cliente lista comentarios y no ve notas internas.
- Estado: hecha

### T2.8 ABM de usuarios
- Objetivo: `GET/POST/PUT/DELETE /api/users` y `GET /api/users/assignable`.
- Archivos: `Controllers/UsersController.cs`, `Services/UserService.cs`, `Dtos/UserDtos.cs`
- Detalle: DELETE desactiva y revoca todos los refresh tokens del usuario (si no, al reactivarlo volverían a servir). Contraseña inicial en el alta (mín. 10). Empresa obligatoria si es Cliente.
- Seguridad: solo Admin (salvo `assignable`: Técnico y Admin). Admin no puede desactivarse ni bajarse el rol.
- Tests: Técnico lista usuarios → 403; email duplicado → 409; admin se desactiva → 400; respuesta nunca incluye `PasswordHash`.
- Estado: hecha

### T2.8b Tests con el mismo aislamiento que la base real
- Objetivo: que los tests corran con `READ_COMMITTED_SNAPSHOT`, como la base que crea EF Core (antes usaban `master`, que no lo admite).
- Archivos: `SqlServerFixture.cs`, `ModelTests.cs`, `TicketDetailTests.cs`, `docs/arquitectura.md`
- Tests: la base tiene RCSI activo; leer un ticket con una escritura sin confirmar no se bloquea.
- Estado: hecha

### T2.9 Sistemas y tablero
- Objetivo: `GET /api/systems` y `GET /api/dashboard/summary`.
- Archivos: `Controllers/SystemsController.cs`, `Controllers/DashboardController.cs`, `Services/DashboardService.cs`
- Detalle: summary = vencidos (cantidad y lista), sin asignar (cantidad y el más viejo), mediana de primera respuesta, resueltos y reabiertos del período, matriz estado × sistema, carga por técnico por estado. Agregaciones en SQL (`GroupBy`), no en memoria; la mediana puede calcularse en memoria sobre los tiempos del período.
- Tests: conteos correctos con datos sembrados en el test; Técnico → 403.
- Estado: hecha

### T2.10 Endurecer la API
- Objetivo: headers de seguridad, ProblemDetails global, CORS de producción, `/health`.
- Archivos: `Program.cs`, `Auth/SecurityHeadersMiddleware.cs`
- Detalle: CSP, HSTS (fuera de Development), `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'`. Excepciones no manejadas → 500 sin detalle fuera de Development. CORS solo con el origen configurado. Rate limit propio en `/api/auth/refresh`, más holgado que el de login. Los 401 y 429 del middleware también salen como ProblemDetails.
- Tests: headers presentes; excepción forzada no filtra stack trace en Production.
- Estado: hecha

---

## Fase 3: Esqueleto y componentes (etapa 1)

### T3.1 Estilos globales desde el diseño
- Objetivo: tokens y estilos base del prototipo en el proyecto Angular.
- Referencia visual: `design/screens/estados-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `web/src/styles/_tokens.scss`, `web/src/styles/_base.scss`, `web/src/styles.scss`
- Detalle: pasar los tokens (`:root`) y los componentes base (botones, campos, chips, segmentado, panel, tabla) de `design/app.css` a SCSS. Fuentes IBM Plex Sans y Mono. Lo específico de cada pantalla va en el SCSS de su componente.
- Criterios de aceptación: una página de prueba con botones e inputs se ve igual que `design/estados.html`.
- Estado: hecha

### T3.2 Layout con barra lateral por rol
- Objetivo: `ShellComponent` con barra lateral de vistas (desktop; íconos entre 1100 y 1280 px) y barra superior + pestañas (menos de 760 px), y `<router-outlet>`.
- Referencia visual: `design/screens/tickets-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `core/layout/shell.component.ts|html|scss`
- Detalle: los links salen de una lista por rol (como `design/shell.js`). Por ahora el usuario es un mock.
- Criterios de aceptación: igual a `design/tickets.html` en 1920 y 390 px.
- Tests: con rol Admin muestra Tablero y Usuarios; con Cliente no.
- Estado: hecha

### T3.3 Piezas compartidas del ticket
- Objetivo: `StatusBadgeComponent` (punto + texto), `PriorityTagComponent` (etiqueta con texto), `WaitTimeComponent` (tiempo sin respuesta con barrita contra el plazo, normal / por vencer al 75 % / vencido) y `ticket-meta.ts` (textos, colores y plazos por prioridad).
- Referencia visual: `design/screens/tickets-{1920,1280,768,390}.png` · `design/screens/ticket-detail-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `shared/ticket-meta.ts`, `shared/ticket-badges.component.ts` (estado y prioridad), `shared/wait-time.component.ts`
- Detalle: reciben datos con `input()`. Siempre renderizan el texto. `WaitTime` calcula la fracción con `computed`.
- Tests: cada estado muestra su texto; 80 % del plazo da "por vencer"; 100 % da "vencido"; resuelto muestra solo la fecha.
- Estado: hecha

### T3.4 Listado con datos de prueba y fila hija
- Objetivo: `TicketListComponent` con datos escritos a mano y `TicketRowComponent` hijo.
- Referencia visual: `design/screens/tickets-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `features/tickets/ticket-list.component.*`, `features/tickets/ticket-row.component.ts`
- Detalle: la fila recibe el ticket con `input()` y emite `selected` con `output()` (concepto "sí o sí" de la etapa 1). `@for` con `track ticket.id`.
- Tests: renderiza N filas; clic en la fila emite el id.
- Estado: hecha

---

## Fase 4: Servicios, HTTP y login (etapas 2 y 5)

### T4.1 AuthService y proxy
- Objetivo: `provideHttpClient`, `proxy.conf.json` y `AuthService` con signals (`user`, `isLoggedIn`, `role`).
- Archivos: `app.config.ts`, `proxy.conf.json`, `core/auth/auth.service.ts`
- Detalle: token en memoria. Al arrancar la app intenta `refresh` para recuperar la sesión (`provideAppInitializer`).
- Seguridad: nunca escribir el token en `localStorage`/`sessionStorage`.
- Tests: login guarda usuario; logout limpia; refresh fallido deja sesión vacía.
- Estado: hecha

### T4.2 Interceptors
- Objetivo: `authInterceptor` (header Authorization y reintento con refresh ante 401) y `errorInterceptor` (ProblemDetails a mensaje).
- Archivos: `core/interceptors/auth.interceptor.ts`, `core/interceptors/error.interceptor.ts`
- Detalle: un solo refresh en vuelo aunque fallen varias requests a la vez, y coordinado entre pestañas (por ejemplo, Web Locks): dos pestañas que refrescan juntas cuentan como reuso y cierran la sesión. Si el refresh falla, logout y al login.
- Tests: agrega el header; ante 401 refresca y reintenta una vez; si vuelve a fallar navega a `/login`.
- Pendiente anotado: "Salir" hoy es solo un link a `/login`; tiene que llamar a `POST /api/auth/logout`, si no la cookie de refresh sigue viva.
- Estado: hecha

### T4.2b Usuario real y menú de cuenta en el shell
- Objetivo: el shell muestra el usuario de la sesión y se puede salir y llegar a todas las vistas en cualquier ancho.
- Archivos: `core/layout/shell.component.ts|html|scss`
- Detalle: reemplaza `MOCK_USER` por `AuthService`. A 1280 px o menos (y en la barra superior del celular) el avatar abre un menú con "Salir"; en el celular suma las vistas y los sistemas. "Salir" llama a `POST /api/auth/logout`. El menú no está en el prototipo: usa sus tokens y piezas. Si el logout falla, avisar y ofrecer reintentar en lugar de navegar como si hubiera salido, porque la cookie sigue viva.
- Tests: "Salir" cierra la sesión y navega a `/login`; el menú se maneja con teclado (Escape cierra y devuelve el foco); el rol sale de la sesión.
- Estado: hecha

### T4.3 Pantalla de login
- Objetivo: login como `design/login.html` con Reactive Forms.
- Referencia visual: `design/screens/login-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `features/auth/login.component.ts|html|scss`
- Detalle: errores solo con `touched`. Botón con estado cargando. Botones de demo solo si `environment.demo` es true. `returnUrl` se usa con `router.navigateByUrl` y solo si empieza con una sola `/`.
- Tests: email inválido no envía; credenciales malas muestran la alerta; ok navega según rol.
- Estado: hecha

### T4.3b Cantidades de la bandeja en la API
- Objetivo: `GET /api/tickets/counts`, para los números de la barra lateral con un solo pedido.
- Archivos: `Controllers/TicketsController.cs`, `Services/TicketService.cs`, `Dtos/TicketDtos.cs`
- Detalle: activos, asignados a mí, sin asignar, vencidos, esperando al cliente, resueltos y activos por sistema. Cada número coincide con el total de su vista en la bandeja.
- Seguridad: mismo filtro de propiedad que el listado: un Cliente cuenta solo lo suyo.
- Tests: cada cantidad coincide con el total del listado; Cliente no cuenta ajenos; sin token → 401.
- Estado: hecha

### T4.3c Tickets de demo en el seed
- Objetivo: que la bandeja, el detalle y el tablero tengan datos en desarrollo.
- Archivos: `Data/DemoTickets.cs`, `Data/Seed.cs`
- Detalle: los tickets del prototipo con comentarios e historial, fechas relativas al momento del seed. Solo en Development y solo si no hay tickets.
- Tests: correrlo dos veces no duplica; con tickets cargados no agrega nada; fuera de Development no corre.
- Estado: hecha

### T4.4 Listado con datos reales
- Objetivo: `TicketsService` y el listado contra la API, con carga, vacío y error.
- Referencia visual: `design/screens/tickets-{1920,1280,768,390}.png` · `design/screens/estados-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `features/tickets/tickets.service.ts`, `features/tickets/ticket-list.component.*`
- Detalle: estados de `design/estados.html` (esqueleto, vacío, error con reintentar).
- Tests: muestra esqueleto mientras carga; vacío; error con botón que reintenta.
- Estado: hecha

---

## Fase 5: Routing y guards (etapas 3 y 5)

### T5.1 Rutas
- Objetivo: `/login`, `/tickets`, `/tickets/nuevo`, `/tickets/:id`, `/tickets/:id/editar`, `/admin/tablero`, `/admin/usuarios` y 404.
- Archivos: `app.routes.ts`, `features/not-found.component.ts`
- Detalle: `loadComponent` en todas menos login; `withComponentInputBinding()` para recibir `id` como input. Comodín `**` al final.
- Tests: ruta inexistente muestra 404.
- Estado: hecha

### T5.2 Guards
- Objetivo: `authGuard` y `roleGuard`, y redirección inicial por rol (Admin → tablero, resto → tickets).
- Archivos: `core/guards/auth.guard.ts`, `core/guards/role.guard.ts`
- Tests: sin sesión → `/login?returnUrl=`; Técnico a `/admin/usuarios` → `/tickets`.
- Estado: hecha

### T5.3a Detalle del ticket: cabecera y conversación (lectura)
- Objetivo: detalle como `design/ticket-detail.html`: migas, cabecera, propiedades y conversación (mensajes del cliente, respuestas, notas internas y cambios de estado). El mismo componente se usa como vista previa en la bandeja (recibe el `id` con `input()`).
- Referencia visual: `design/screens/ticket-detail-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `features/tickets/ticket-detail.component.*`, `features/tickets/ticket-thread.component.*`
- Detalle: la actividad mezcla comentarios y cambios de estado ordenados por fecha. Solo lectura: las acciones son de T6.3.
- Tests: 404 de la API muestra estado "no encontrado".
- Estado: hecha

### T5.3b Columna de datos del ticket
- Objetivo: columna con Datos, Recorrido del estado y Del mismo cliente; a dos columnas hasta 1100 px y apilada debajo.
- Referencia visual: `design/screens/ticket-detail-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `features/tickets/ticket-aside.component.*`
- Tests: datos y fechas; recorrido desde el alta; "Del mismo cliente" (empresa idéntica, sin el actual, hasta 2, oculto si falla).
- Estado: hecha

---

## Fase 6: Formularios y filtros (etapa 4)

### T6.1a Filtros en la URL y paginador
- Objetivo: los filtros de la bandeja (`view`, `status`, `priority`, `systemId`, `q`, `sort`, `page`) viven en query params, que se pueden compartir y sobreviven al F5, y el listado pagina.
- Referencia visual: `design/screens/tickets-{1920,1280,768,390}.png` y el HTML del prototipo.
- Archivos: `shared/ticket-views.ts`, `shared/paginator.component.ts`, `features/tickets/ticket-list.component.*`
- Detalle: `view` y `systemId` se combinan. Los estados que admite cada vista salen de `TICKET_VIEWS`. Página fuera de rango va a la última. Sin resultados con filtros: "Limpiar filtros". El shell pide cantidades y sistemas solo al cambiar ruta, `view` o `systemId`.
- Tests: lectura y escritura de la URL, paginador, página fuera de rango, refresco del shell.
- Estado: hecha

### T6.1b Búsqueda, chips y orden
- Objetivo: búsqueda mientras se escribe, chips de estado, prioridad y sistema, y orden.
- Referencia visual: `design/screens/tickets-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `features/tickets/ticket-filters.component.*`, `features/tickets/ticket-list.component.*`
- Detalle: `valueChanges` + `debounceTime(300)` + `distinctUntilChanged`; el `switchMap` del listado cancela el pedido anterior. Chips y orden son `<select>` nativos. El botón "Filtro" del diseño no va: los tres filtros ya están a la vista.
- Tests: escribir rápido dispara una sola request; quitar un chip actualiza la URL.
- Estado: hecha

### T6.2a Formulario de alta
- Objetivo: `design/ticket-form.html` en Reactive Forms, para `/tickets/nuevo`.
- Referencia visual: `design/screens/ticket-form-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `features/tickets/ticket-form.component.ts|html|scss`
- Detalle: mismos límites que el back sobre el texto recortado (título 8–120, descripción 20–4000). "Dónde pasa" del diseño no va (no existe en el modelo): en su lugar, "Asignado a", solo para Técnico/Admin; para el Cliente el sistema ocupa la fila. Los errores de la API van a su campo o a una alerta. Al crear se reemplaza el formulario en el historial.
- Tests: no envía inválido; límites con espacios; Cliente no ve "Asignado a"; cuerpo enviado; 400 por campo, 403, doble envío.
- Estado: hecha

### T6.2b Edición del ticket
- Objetivo: el mismo formulario para `/tickets/:id/editar`, con acceso desde el detalle.
- Archivos: `features/tickets/ticket-form.component.ts|html`, `features/tickets/ticket-detail.component.ts|html`
- Detalle: precarga con `patchValue` y manda el `rowVersion` recibido. Un sistema o asignado inactivo que el ticket ya tenía sigue elegido. Conflicto 409: aviso y "Cargar la última versión" (nunca recarga sola). El Cliente solo edita un ticket Abierto. Link "Editar" en el detalle (no está en el diseño).
- Tests: edición precarga; inactivos; 409 con y sin recarga; ticket que ya no se puede editar; permisos del link.
- Estado: hecha

### T6.3a Responder en el detalle
- Objetivo: responder al cliente o dejar una nota interna, y "Responder y pasar a En espera".
- Referencia visual: `design/screens/ticket-detail-{1920,1280,768,390}.png` y el HTML del prototipo.
- Archivos: `features/tickets/ticket-reply.component.*`, `features/tickets/ticket-detail.component.*`, `features/tickets/tickets.service.ts`
- Detalle: el Cliente no ve "Nota interna". Un ticket Cerrado no admite respuestas. Después de responder se recarga el detalle (cambia el `RowVersion`) sin perder la pantalla.
- Tests: comentar agrega a la actividad; un fallo no borra lo escrito; si se envía la respuesta pero falla el estado, no se reenvía.
- Estado: hecha

### T6.3b Menú de opciones y confirmación
- Objetivo: las dos piezas compartidas de las acciones del detalle.
- Archivos: `shared/option-menu.component.ts|scss`, `shared/confirm-dialog.component.ts`
- Detalle: lista con `aria-haspopup="listbox"` (no un `<select>`: en Windows las flechas cambiarían el valor), manejable con teclado y con `show()` público para T6.4. Diálogo con `showModal()` y el foco en la opción que no cambia nada.
- Tests: teclado, Escape, clic afuera, deshabilitado; cancelar no confirma.
- Estado: hecha

### T6.3c Estado y asignado
- Objetivo: cambiar estado y asignado desde la cabecera, y "Marcar resuelto".
- Referencia visual: `design/screens/ticket-detail-{1920,1280,768,390}.png` y el HTML del prototipo.
- Archivos: `features/tickets/ticket-actions.component.*`, `features/tickets/ticket-detail.component.*`, `features/tickets/tickets.service.ts`
- Detalle: solo transiciones válidas para el rol; cerrar pide confirmación porque es final. El valor cambia cuando la API confirma; ante 400, 403, 404 o 409 se recarga y se avisa.
- Tests: transición inválida no aparece; un error vuelve a mostrar el valor real.
- Estado: hecha

### T6.3d Avisos de éxito y borrado
- Objetivo: toast de éxito y "Eliminar ticket" (solo Admin) con confirmación.
- Referencia visual: `design/screens/estados-1920.png` · `design/screens/ticket-detail-1920.png` y el HTML del prototipo.
- Archivos: `shared/toast.service.ts`, `shared/toast.component.ts`, `features/tickets/ticket-aside.component.*`
- Tests: cancelar el diálogo no borra; el aviso no se va con el foco o el mouse encima.
- Estado: hecha

### T6.4a Bandeja: vista previa y selección
- Objetivo: lista + ticket abierto al costado desde 1101 px; hasta 1100 px solo la lista y la fila navega a `/tickets/:id`.
- Referencia visual: `design/screens/tickets-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `features/tickets/inbox.component.*`, `features/tickets/ticket-list.component.*`, `features/tickets/ticket-detail.component.*`
- Detalle: el elegido vive en la URL (`/tickets?sel=1287`); cambiar filtros, vista, orden o página lo quita. Cambiar `sel` no vuelve a pedir el listado. Tras un cambio en la vista previa la lista se actualiza sin esqueleto. Las migas usan el mismo título que el listado.
- Tests: F5 y atrás con `sel`, `sel` inválido o inexistente, cruzar 1100 px, recarga en segundo plano.
- Estado: hecha

### T6.4b Bandeja: atajos de teclado y foco
- Objetivo: J/K y flechas para moverse, A asignarse, E estado, R responder, / buscar.
- Referencia visual: `design/screens/tickets-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `features/tickets/inbox-keys.directive.ts`, `features/tickets/inbox.component.*`, `features/tickets/ticket-list.component.*`
- Detalle: los atajos se ignoran al escribir, con modificadores o con un menú o diálogo abierto. Una sola parada de Tab en la lista. El pie muestra solo los atajos que valen para el rol y el ancho.
- Los atajos de una letra y "/" se pueden apagar desde el pie de la lista (WCAG 2.1.4). La preferencia queda en `localStorage`; flechas y Enter siguen.
- Tests: J mueve la selección; escribir "j" en la búsqueda no la mueve; R pone el foco en la respuesta.
- Estado: hecha

### T6.4c Bandeja: no perder el borrador
- Objetivo: con texto en la caja de respuesta, J, K y el clic en otra fila piden confirmación.
- Archivos: `features/tickets/inbox.component.*`, `features/tickets/ticket-reply.component.ts`
- Tests: "Seguir escribiendo" conserva el texto y el elegido; "Descartar" cambia de ticket.
- Estado: hecha

---

## Fase 7: Signals y admin (etapa 6)

### T7.1 Estado de la lista en signals
- Objetivo: filtros, página y carga como `signal`/`computed`; resultados con `toSignal`.
- Archivos: `features/tickets/ticket-list.component.ts`, `features/tickets/tickets.service.ts`
- Detalle: nada de `effect` para copiar valores; `computed` para derivados (ej. "Mostrando 1–10 de 42").
- Tests: cambiar de página actualiza el rango mostrado.
- Estado: hecha

### T7.2a Tablero: indicadores y matriz
- Objetivo: `design/dashboard.html` con datos de `/dashboard/summary`: encabezado con período, 4 indicadores y matriz estado × sistema.
- Referencia visual: `design/screens/dashboard-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `features/admin/dashboard.component.ts|html|scss`, `features/admin/dashboard.service.ts`
- Detalle: período en la URL (`days=7`). Cada celda mayor que 0 navega a la bandeja filtrada. T7.2 se partió por el límite de líneas.
- Tests: renderiza los indicadores; clic en una celda navega con estado y sistema como filtro.
- Estado: hecha

### T7.2b Tablero: vencidos y carga por técnico
- Objetivo: las dos secciones que faltan del tablero.
- Archivos: `features/admin/dashboard.component.ts|html|scss`
- Detalle: la fila de vencidos es la del listado. Barras a 10 % por ticket; si alguien pasa de 10, todas a escala de ese máximo.
- Tests: abre el ticket; sin vencidos; anchos de las barras y números en texto.
- Estado: hecha

### T7.3a1 Paginador numerado y servicio de usuarios
- Objetivo: la base del listado de usuarios.
- Archivos: `shared/paginator.component.ts`, `features/admin/users.service.ts`
- Detalle: `numbered` muestra "1 2 3 ›", con puntos suspensivos si hay más de 7 páginas; la bandeja no cambia. T7.3a se partió por el límite de líneas.
- Tests: páginas, página actual, última página, puntos suspensivos; el pedido lleva los filtros.
- Estado: hecha

### T7.3a2 Listado de usuarios
- Objetivo: la tabla de `design/usuarios.html` con paginador numerado.
- Referencia visual: `design/screens/usuarios-{1920,1280,768,390}.png` y el HTML del prototipo. Tiene que quedar igual en los cuatro anchos.
- Archivos: `features/admin/users.component.ts|html|scss`
- Detalle: página y rol en la URL, estados de carga, vacío y error, subtítulo con los totales.
- Tests: columnas y totales; página fuera de rango; error con reintentar.
- Estado: hecha

### T7.3a3 Búsqueda y filtro por rol
- Objetivo: la cabecera de la tabla.
- Archivos: `features/admin/users.component.ts|html|scss`
- Detalle: igual que en la bandeja (`debounceTime(300)`), y "Limpiar filtros" sin resultados.
- Tests: buscar rápido hace un solo pedido; filtrar por rol vuelve a la página 1.
- Estado: hecha

### T7.3b1 Alta de usuario
- Objetivo: el panel de alta en Reactive Forms, con los límites del back.
- Archivos: `features/admin/user-form.component.ts|html|scss`, `features/admin/users.service.ts`
- Detalle: suma "Contraseña inicial", que el diseño no muestra. Empresa solo para clientes. T7.3b se partió por el límite de líneas.
- Tests: email duplicado muestra error del campo; la contraseña no queda en memoria.
- Estado: hecha

### T7.3b2 Edición de usuario
- Objetivo: el mismo formulario para editar, con "Usuario activo".
- Archivos: `features/admin/user-form.component.ts|html`, `features/admin/users.service.ts`
- Tests: precarga y cuerpo enviado; el propio admin no puede quitarse el rol ni desactivarse; los dos 409.
- Estado: hecha

### T7.3b3 Panel en el listado y baja
- Objetivo: abrir el panel desde el listado, desactivar con confirmación y avisar antes de descartar cambios.
- Referencia visual: `design/screens/usuarios-{1920,1280,768,390}.png` y el HTML del prototipo.
- Archivos: `features/admin/users.component.ts|html|scss`, `features/admin/user-form.component.ts|html`, `features/admin/users.service.ts`
- Tests: foco al abrir y cerrar; descartar cambios; no se ofrece desactivar al propio admin; recarga después de cada cambio.
- Estado: hecha

### T7.3c Código de error en los conflictos de usuarios
- Objetivo: distinguir los dos 409 de usuarios sin deducirlo por contexto.
- Archivos: `Services/UserService.cs`, `Controllers/UsersController.cs`, `Dtos/UserDtos.cs`, `core/http/api-error.ts`, `features/admin/user-form.component.ts`
- Detalle: extensión `code` en el ProblemDetails (`duplicate_email`, `last_admin`). Textos sin cambios.
- Tests: la API manda el código; sin `code`, el 409 va a la alerta.
- Estado: hecha

---

## Fase 8: Cierre (etapa 7)

### T8.1 Revisión de seguridad y accesibilidad
- Objetivo: pasar la skill `seguridad-fullstack` y un chequeo AA (teclado, foco, contraste) de todas las pantallas.
- Detalle: corregir lo que salga en tareas nuevas, no acá.
- Estado: hecha

### T8.1a Correcciones de accesibilidad
- Objetivo: cumplir AA en lo que marcó la revisión.
- Detalle: controles enfocados tapados por las pestañas del celular, atajos que se puedan apagar en todo ancho, conversación con scroll enfocable, desborde del tablero a 320 px, lista de vencidos, campos obligatorios, encabezados, objetivos táctiles y un contraste.
- Estado: hecha

### T8.1b Correcciones de seguridad
- Objetivo: CSP en el front y límites más ajustados en la API.
- Detalle: `_headers` con CSP y build compatible, errores 400 sin nombres internos, tamaño máximo del cuerpo, `Cache-Control: no-store`, HSTS de un año y auditoría de dependencias en CI.
- Estado: hecha

### T8.1c Borrar un ticket exige un admin activo
- Objetivo: que un admin dado de baja o sin el rol no pueda borrar tickets con el access token que todavía le dura hasta 15 minutos.
- Detalle: `TicketService.DeleteAsync` verifica en la base que quien llama siga siendo admin activo; si no, 403 con el mismo mensaje del ABM de usuarios y el ticket queda.
- Tests: admin activo borra; admin dado de baja y admin degradado con token vigente reciben 403 y el ticket sigue; ticket inexistente sigue dando 404.
- Estado: hecha

### T8.1d Restablecer la contraseña de un usuario
- Objetivo: cumplir lo que promete el login ("un admin puede restablecerla").
- Detalle: `PUT /api/users/{id}/password`, solo admin activo verificado en la base, con las mismas reglas de contraseña que el alta. Guarda el hash y revoca los refresh tokens del usuario en la misma transacción. No sirve para la propia cuenta (400). En la edición de otro usuario, un campo "Contraseña nueva" con su botón, separado de "Guardar cambios" y hecho con las piezas del alta (no está en el diseño; lo aprobó Danilo el 26/12/2026).
- Tests: la nueva entra y la vieja no; las sesiones abiertas no se renuevan; corta o larga 400; propia 400; inexistente 404; técnico y cliente 403; admin dado de baja 403; en el front, validación, éxito, error y que la contraseña no quede en el formulario.
- Estado: hecha

### Deuda anotada
- Los refresh tokens vencidos no se borran nunca: la tabla `RefreshTokens` crece con cada refresh. No molesta en la demo; en producción haría falta una limpieza periódica.
- Si la sesión vence al guardar un ticket o una respuesta, lo escrito se pierde al volver a entrar. Una opción es un borrador en memoria atado al usuario; nunca en `localStorage`.
- Salir del formulario con el guardado en curso no lo deshace: el ticket puede quedar creado sin aviso.
- Salir de una pantalla con cambios sin guardar (usuarios, ticket) no pregunta: haría falta un `canDeactivate` común.
- Buscar un usuario por email deja el email en la URL y en el historial; al publicar, revisar que el proxy no guarde la URL completa en sus logs.
- La celda "Resuelto" del tablero lleva a la vista de resueltos del sistema, que no filtra por período: puede mostrar más tickets que el número.
- Filtrar, volver atrás, la barra lateral o achicar la ventana a menos de 1101 px descartan una respuesta sin enviar sin preguntar.
- Edición de usuario, "Contraseña nueva": lo que se escribe mientras hay un guardado en curso se pierde sin aviso (alcanza con `[readonly]="saving()"`), "Desactivar usuario" también la descarta, y pasar con Tab por el campo vacío muestra el error de largo aunque sea opcional.
- axe marca `label-content-name-mismatch` (WCAG 2.5.3) en el botón de cuenta, los enlaces de sistemas de la barra lateral y "Asignado a" del detalle: revisar si el nombre accesible tiene que incluir el texto visible tal cual.

### T8.2 README final y guion de 5 minutos
- Objetivo: README con capturas reales de la app, cómo levantarla y un guion para recorrer el código en una entrevista.
- Archivos: `README.md`, `docs/guion-entrevista.md`
- Estado: hecha

### T8.3 Deploy (opcional)
- Objetivo: front en Cloudflare Pages, API y base en Azure, con el checklist de `docs/arquitectura.md §6`.
- Seguridad: verificar SSL Full (strict), WAF, rate limiting en login y que la base no esté expuesta. Detrás de Cloudflare, configurar `ForwardedHeaders` solo con proxies conocidos (si no, los límites de login y refresh cuentan la IP del proxy, y HSTS no sale porque la API ve HTTP). Front y API tienen que compartir dominio registrable (dominio propio con subdominios, o proxy de `/api`): con `SameSite=Strict` la cookie de refresh no viaja entre los dominios gratuitos de Pages y Azure. Con dominio propio, sumar `Strict-Transport-Security` a `web/public/_headers`: hoy HSTS solo lo manda la API. El tope de 64 KB es de Kestrel: si la API corre dentro de IIS (App Service Windows), comprobarlo y, si no aplica, fijarlo con `IISServerOptions.MaxRequestBodySize`.
- Estado: pendiente
