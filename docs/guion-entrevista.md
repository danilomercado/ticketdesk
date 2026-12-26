# Guion de entrevista: TicketDesk en 5 minutos

Un solo recorrido: un cliente carga un ticket, el técnico lo responde y el admin lo ve en el tablero. Las frases en cita son para decir en voz alta; adaptalas, no las leas.

## Preparación (media hora antes)

- [ ] Recrear la base para que los tickets no estén todos vencidos ([README](../README.md#recrear-la-base-antes-de-mostrarla); borra los datos locales).
- [ ] Levantar base, API y web, y entrar una vez con cada rol.
- [ ] Tres ventanas con sesiones separadas (tres perfiles del navegador, por ejemplo): cliente (Pablo), técnico (Tomás) y admin (Martín). No sirven tres pestañas: la cookie es una y la app avisa que se abrió otra cuenta. Varias ventanas de incógnito también la comparten.
- [ ] Contraseña de demo a mano, sin que se vea al compartir pantalla.
- [ ] Ventana maximizada de 1280 px o más (debajo de 1101 px desaparece la vista previa).
- [ ] Editor con estos archivos abiertos: `ticket-form.component.ts`, `auth.interceptor.ts`, `ticket-list.component.ts`, `TicketService.cs`, `AuthService.cs`.
- [ ] No ensayar el login muchas veces seguidas: son 5 intentos por minuto.
- [ ] Probar que las capturas de `docs/capturas/` abren (plan B).

## Minuto a minuto

### 0:00 a 1:00 · Qué es y el cliente

**Mostrar:** la ventana del cliente, "Mis tickets", y "Nuevo ticket".

> "TicketDesk es un gestor de incidencias para sistemas en mantenimiento. Hay tres roles: el cliente carga, el técnico resuelve y el admin supervisa. El front es Angular 22 zoneless y el back .NET 10 con SQL Server."

> "Entro como cliente. Solo veo mis tickets, y eso lo decide el back, no la pantalla."

**Hacer:** cargar un ticket. Título "No se puede confirmar la factura A", sistema Facturación, prioridad Alta, descripción "Al confirmar la factura aparece un error y no se guarda." (mínimo 20 caracteres). "Crear ticket".

### 1:00 a 1:45 · El formulario

**Abrir:** `web/src/app/features/tickets/ticket-form.component.ts:114`

> "Es un Reactive Form. Los límites son los mismos que valida la API, sobre el texto recortado. El front avisa antes, pero el que manda es el back: si devuelve 400, el error cae en su campo."

> "El cliente no ve 'Asignado a'. Y si lo mandara a mano, la API responde 403."

### 1:45 a 3:00 · El técnico

**Mostrar:** la ventana del técnico, vista "Sin asignar". El ticket nuevo queda **abajo de todo**: la lista ordena por urgencia y recién empezó a correr su plazo.

> "La bandeja ordena por cuánto hace que el cliente espera, contra el plazo de la prioridad. Lo nuevo va al final; lo vencido, arriba."

**Hacer:** clic en el ticket (se abre al costado), tecla `A` para asignárselo, escribir "Lo estamos revisando. ¿Qué número de factura era?" y "Responder y pasar a En espera".

> "Respondo sin salir de la lista. La respuesta pública reinicia el reloj; una nota interna no, y el cliente ni se entera."

**Abrir:** `web/src/app/features/tickets/ticket-list.component.ts:116`

> "Los filtros están en la URL. El listado sale de ahí: URL, `switchMap` al pedido y `toSignal` a la plantilla. Si cambio de filtro antes de que responda el anterior, el viejo se cancela."

### 3:00 a 4:00 · El admin

**Mostrar:** la ventana del admin, "Tablero" (recargar si ya estaba abierto). Señalar vencidos, la matriz estado por sistema y la carga por técnico. Clic en la celda "En espera" de Facturación: abre la bandeja filtrada, con el ticket recién respondido.

> "El tablero sale de agregaciones con `GroupBy` en SQL. Cada celda es un link a la bandeja con los mismos filtros en la URL."

**Abrir (si hay tiempo):** `api/TicketDesk.Api/Services/DashboardService.cs:110`

### 4:00 a 5:00 · Seguridad y cierre

**Abrir:** `api/TicketDesk.Api/Services/TicketService.cs:422`

> "Todo lo que lee o cambia un ticket pasa por este filtro. Un cliente que pide un ticket ajeno recibe 404, igual que si no existiera."

**Hacer (opcional):** en la ventana del cliente, escribir en la URL el id de un ticket de otra empresa (con la base recién creada, `/tickets/11` es de Cooperativa Agrovial). Sale "No encontramos este ticket".

> "El token de acceso vive en memoria y el refresh en una cookie que JavaScript no puede leer. Hay 395 tests en la API contra un SQL Server real y 716 en el front, y corren en GitHub Actions en cada push."

> "Puedo abrir cualquiera de estas partes: la sesión, los filtros o los permisos."

## Recorridos de código

### 1. Login y renovación de sesión

| Paso | Dónde | Qué pasa |
|---|---|---|
| 1 | `web/src/app/features/auth/login.component.ts:58` | `submit()`: valida el formulario y llama a `AuthService.login`. |
| 2 | `web/src/app/core/auth/auth.service.ts:27` | Pide el login y guarda la sesión en un signal privado (línea 17). Nada en `localStorage`. |
| 3 | `api/TicketDesk.Api/Controllers/AuthController.cs:18` | Endpoint anónimo, con límite de 5 por minuto. |
| 4 | `api/TicketDesk.Api/Services/AuthService.cs:23` | Verifica la clave. Si el email no existe, compara contra un hash falso para que tarde parecido. Al guardar (línea 35) confirma, con el lock de usuarios, que la clave no cambió y que sigue activo. |
| 5 | `api/TicketDesk.Api/Controllers/AuthController.cs:78` | El refresh sale en cookie `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`. |
| 6 | `web/src/app/core/interceptors/auth.interceptor.ts:15` | Cada pedido a la API lleva `Authorization: Bearer`. |
| 7 | `web/src/app/core/interceptors/auth.interceptor.ts:21` | Ante un 401, refresca (línea 24) y reintenta una sola vez. |
| 8 | `web/src/app/core/auth/auth.service.ts:40` | Los pedidos simultáneos comparten un refresh; `navigator.locks` (línea 107) coordina las pestañas. |
| 9 | `api/TicketDesk.Api/Services/AuthService.cs:82` | Rotación con un UPDATE condicional: gana un solo pedido. Un token ya usado revoca la cadena (línea 65). |
| 10 | `web/src/app/app.config.ts:40` | Al arrancar la app intenta un refresh: así la sesión sobrevive al F5. |

> "Si alguien roba un refresh token y lo usa después de que se rotó, se cae toda la sesión."

### 2. Filtros en la URL con switchMap

| Paso | Dónde | Qué pasa |
|---|---|---|
| 1 | `web/src/app/features/tickets/ticket-filters.component.ts:86` | La búsqueda: `debounceTime(300)` y `distinctUntilChanged`. |
| 2 | `web/src/app/features/tickets/ticket-list.component.ts:224` | `apply()` es el único lugar que escribe la URL; cambiar un filtro vuelve a la página 1. |
| 3 | `web/src/app/features/tickets/ticket-list.component.ts:98` | `queryParamMap` se convierte en un filtro tipado. |
| 4 | `web/src/app/shared/ticket-views.ts:118` | `parseTicketFilter`: lo inválido en la URL se ignora. |
| 5 | `web/src/app/features/tickets/ticket-list.component.ts:110` | Elegir un ticket cambia la URL pero no el pedido, así que no se vuelve a pedir la lista. |
| 6 | `web/src/app/features/tickets/ticket-list.component.ts:116` | `switchMap` cancela el pedido anterior; `toSignal` expone el estado (cargando, error, vacío, listo). |
| 7 | `web/src/app/features/tickets/tickets.service.ts:25` | `GET /api/tickets` con los parámetros. |
| 8 | `api/TicketDesk.Api/Services/TicketService.cs:33` | Permiso primero, después filtros, `CountAsync` (línea 77) y `Skip`/`Take` (línea 83). |

### 3. Permisos, `Visible(user)` y el 404

| Paso | Dónde | Qué pasa |
|---|---|---|
| 1 | `api/TicketDesk.Api/Program.cs:55` | Por defecto, todo endpoint exige usuario autenticado. |
| 2 | `api/TicketDesk.Api/Auth/CurrentUser.cs:12` | El id y el rol salen del token validado, nunca del cuerpo del pedido. |
| 3 | `api/TicketDesk.Api/Controllers/TicketsController.cs:37` | `GET /api/tickets/{id}`. |
| 4 | `api/TicketDesk.Api/Services/TicketService.cs:422` | `Visible(user)`: el personal ve todo; un cliente, solo lo que creó. |
| 5 | `api/TicketDesk.Api/Services/TicketService.cs:127` | El detalle parte de `Visible`; si no hay fila, devuelve null. |
| 6 | `api/TicketDesk.Api/Controllers/TicketsController.cs:121` | Null se traduce a 404 "El ticket no existe." |
| 7 | `web/src/app/features/tickets/ticket-detail.component.ts:216` | La pantalla muestra "No encontramos este ticket". |
| 8 | `api/TicketDesk.Api.Tests/TicketDetailTests.cs:82` | El test: ajeno e inexistente dan la misma respuesta, al leer y al editar. |

> "Es 404 y no 403 para no confirmar que el ticket existe. El guard de Angular solo esconde pantallas."

## Preguntas probables

### Angular

**¿Qué es un signal y dónde usás `computed`?**
Un valor que avisa cuando cambia. En `auth.service.ts` la sesión es un signal y `user`, `role` y `isLoggedIn` son `computed`: se derivan, no se copian. En la bandeja, lo mismo con el título y la cantidad.

**¿Qué implican `OnPush` y zoneless?**
No está Zone.js, así que Angular no revisa todo ante cualquier evento: se actualiza cuando cambia un signal que la plantilla lee, un input o hay un evento de la plantilla. Los componentes declaran `OnPush`.

**¿`input()` y `output()`?**
La fila del listado recibe el ticket con `input.required` y avisa la selección con `output` (`ticket-row.component.ts`). El dato baja y el evento sube; la fila no conoce ni el router ni la API.

**¿Para qué sirven los guards?**
`authGuard` manda al login con `returnUrl` y `roleGuard` protege `/admin`. Es comodidad de la interfaz: quien protege los datos es la API.

**¿Qué hacen los interceptors y por qué dos?**
`authInterceptor` pone el token y renueva ante un 401. `errorInterceptor` convierte ProblemDetails en un mensaje y manda al login. El orden importa: el de errores va primero para que el de auth vea la respuesta cruda.

**¿Por qué Reactive Forms y no Signal Forms?**
Es lo que hay en los sistemas en mantenimiento, que es el caso que imita el proyecto. El formulario está definido y validado en TypeScript y se prueba sin tocar la plantilla.

### RxJS

**¿Por qué `switchMap`?**
Porque solo me interesa la última respuesta. Si cambio de filtro, el pedido anterior se cancela y no puede pisar al nuevo. No lo usaría para guardar: ahí no quiero cancelar.

**¿`debounceTime`?**
Espera 300 ms sin teclas antes de buscar. Con `distinctUntilChanged` evita pedir lo mismo dos veces.

**¿`forkJoin`?**
El detalle pide el ticket y los comentarios a la vez y muestra cuando están los dos (`ticket-detail.component.ts`). Si uno falla, falla el conjunto; en el shell, donde eso no conviene, cada pedido tiene su `catchError`.

### .NET y SQL

**¿Cómo usás EF Core?**
`DbContext` directo en los servicios, configuración por entidad y migraciones. Sin repositorio genérico encima: `DbContext` ya cumple ese papel.

**¿Qué es el N+1 y cómo lo evitás?**
Una consulta para la lista y una más por cada fila. Acá el listado proyecta a DTO con `Select` (`TicketService.cs`, `Items`), así que los nombres de sistema, cliente y asignado salen en la misma consulta.

**¿Cómo paginás?**
En el servidor, con `Skip`/`Take` y el total aparte. `pageSize` máximo 50: pedir 500 da 400. El orden desempata por id para que las páginas no se pisen.

**¿Concurrencia optimista?**
`Ticket` tiene `RowVersion`. El formulario la recibe y la devuelve; si cambió, 409 y el usuario decide si carga la última versión. No se pisa nada en silencio.

**¿Dónde usás transacciones?**
Cambio de estado más su historial, login, rotación del refresh, comentarios (con `UPDLOCK` sobre el ticket) y el ABM de usuarios, serializado con `sp_getapplock` para que siempre quede un admin activo.

### Seguridad

**¿Por qué no guardás el token en `localStorage`?**
Porque un script inyectado lo lee. En memoria se pierde al recargar, y para eso está el refresh en cookie `HttpOnly`. Lo único que va a `localStorage` es la preferencia de apagar los atajos.

**¿XSS y CSRF?**
XSS: los textos del usuario van con interpolación, sin `innerHTML`, y al publicar una CSP (`web/public/_headers`) solo deja correr scripts propios. CSRF: la cookie es `SameSite=Strict` y solo viaja a `/api/auth`; el resto se autentica con el header `Authorization`.

**¿Inyección SQL?**
EF Core parametriza, incluida la única consulta escrita a mano sobre tickets (`FromSql` con interpolación, que genera parámetros).

**¿Qué pasa si dan de baja a un admin con la sesión abierta?**
El rol viaja en el token, que dura hasta 15 minutos. Por eso lo más delicado (borrar tickets y todo el ABM de usuarios) vuelve a preguntar en la base si sigue siendo admin activo. Restablecer una contraseña además revoca los refresh de ese usuario.

**¿Fuerza bruta?**
Límite de 5 logins por minuto por IP y el mismo mensaje para email o clave incorrectos. Es en memoria y por instancia; detrás de un proxy habría que configurar `ForwardedHeaders`.

### Tests

**¿Qué testeás?**
El camino feliz y los que fallan: inválido, sin permiso, duplicado, ajeno. En la API, integración contra SQL Server real con Testcontainers, porque los bloqueos y los índices no se comportan igual en un proveedor en memoria.

**¿Y el front?**
Vitest: componentes, servicios e interceptors con el HTTP simulado. No tengo tests de punta a punta; es lo que me falta.

## Qué haría distinto o después

- Tests de punta a punta del recorrido de este guion. Es lo primero.
- Que cada uno pueda cambiar su propia contraseña: hoy solo la restablece un admin.
- Un `canDeactivate` común y un borrador en memoria para no perder lo escrito.
- Limpieza periódica de refresh tokens vencidos.
- Publicarlo, con front y API en el mismo dominio (la cookie es `SameSite=Strict`) y los logs sin la URL completa.
- Filtrar por período la celda "Resuelto" del tablero.

> "Sé dónde están los huecos y los tengo anotados."

## Plan B si la demo falla

1. **Capturas:** recorrer en orden `login`, `alta`, `bandeja`, `detalle` y `tablero` en `docs/capturas/`, con el mismo guion.
2. **Código:** los tres recorridos de arriba no necesitan la app.
3. **Tests:** mostrar la última corrida verde en GitHub Actions. Si hay Docker, `cd api && dotnet test --filter TicketDetailTests`; sin Docker, `cd web && npm test`.

> "La demo no levanta, así que se lo muestro por el código y los tests."
