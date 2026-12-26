<div align="center">

<img src="docs/capturas/bandeja-1920.png" alt="TicketDesk: bandeja con la lista de tickets y el ticket abierto al costado" width="100%">

# TicketDesk

**Gestor de incidencias para sistemas en mantenimiento.**
El cliente carga, el técnico resuelve, el admin supervisa.

![Angular](https://img.shields.io/badge/Angular-22-17191e?logo=angular&logoColor=white)
![.NET](https://img.shields.io/badge/.NET-10-17191e?logo=dotnet&logoColor=white)
![SQL Server](https://img.shields.io/badge/SQL%20Server-2022-17191e?logo=microsoftsqlserver&logoColor=white)
![JWT](https://img.shields.io/badge/auth-JWT-17191e?logo=jsonwebtokens&logoColor=white)

</div>

---

## La idea

Una herramienta de soporte para el técnico que la tiene abierta todo el día. La pantalla principal es una **bandeja**: las vistas a la izquierda, la cola en el medio y el ticket abierto a la derecha, para leer, responder y cambiar el estado sin salir de la lista.

Lo que ordena todo es **cuánto hace que el cliente espera respuesta**, contra el plazo de su prioridad (Crítica 1 h, Alta 2 h, Media 1 día, Baja 3 días). La barrita al lado de la hora se pone ámbar cuando está por vencer y roja cuando venció. El estado va siempre con punto y texto, y la prioridad como etiqueta.

## Qué hace

| Rol | Puede |
|---|---|
| **Cliente** | Cargar incidencias, seguir su estado y comentar en sus tickets. Editar uno mientras está Abierto. Cerrar o reabrir uno Resuelto. |
| **Técnico** | Ver todos los tickets, filtrarlos, tomarlos, editarlos, cambiar el estado, asignar y comentar, con notas internas que el cliente no ve. |
| **Admin** | Todo lo anterior, borrar tickets, gestionar usuarios y ver el tablero. |

- Login con JWT (token de acceso en memoria y refresh en cookie `HttpOnly`).
- Listado con filtros por sistema, estado, prioridad y texto, guardados en la URL, con paginación en el servidor.
- Bandeja con vista previa, respuestas al cliente, notas internas y atajos de teclado.
- Tablero con vencidos, tickets por estado y sistema, y carga por técnico.

## Pantallas

Capturas de la app con los datos de demo. Diseñadas sobre **1920×1080**, con layout propio para celular.

### Detalle del ticket
<img src="docs/capturas/detalle-1920.png" alt="Detalle de ticket con la conversación, una nota interna y los datos" width="100%">

### Tablero (admin)
<img src="docs/capturas/tablero-1920.png" alt="Tablero con vencidos, tickets por estado y sistema, y carga por técnico" width="100%">

<table>
<tr>
<td width="50%"><b>Nuevo ticket</b><br><img src="docs/capturas/alta-1920.png" alt="Formulario de alta de ticket"></td>
<td width="50%"><b>Usuarios (admin)</b><br><img src="docs/capturas/usuarios-1920.png" alt="Listado de usuarios con búsqueda y filtro por rol"></td>
</tr>
<tr>
<td colspan="2"><b>Ingresar</b><br><img src="docs/capturas/login-1920.png" alt="Pantalla de ingreso"></td>
</tr>
</table>

### En el celular

<p align="center">
<img src="docs/capturas/bandeja-390.png" alt="Bandeja en el celular" width="30%">
<img src="docs/capturas/detalle-390.png" alt="Detalle en el celular" width="30%">
<img src="docs/capturas/alta-390.png" alt="Alta de ticket en el celular" width="30%">
</p>

El diseño previo está en [`design/`](design): prototipo navegable ([`design/index.html`](design/index.html)), capturas por pantalla y ancho ([`design/screens/`](design/screens)) y el sistema visual en [`DESIGN.md`](DESIGN.md).

## Stack

| Parte | Tecnología |
|---|---|
| Front | Angular 22 standalone y zoneless, signals, Reactive Forms, RxJS, SCSS propio |
| Back | ASP.NET Core Web API (.NET 10) con controllers |
| Datos | Entity Framework Core 10 + SQL Server 2022 |
| Auth | JWT + refresh token rotativo en cookie `HttpOnly` |
| Tests | Vitest (front), xUnit + Testcontainers (back) |
| CI | GitHub Actions |

## Cómo levantarla

### Requisitos

- .NET SDK 10.0.400 o una versión 10 posterior (lo fija `api/global.json`).
- Node.js 22.22.3+, 24.15+ o 26+ (el CI usa la 24) con npm.
- Docker con Compose, para SQL Server 2022.

Los puertos `4200` (web), `5234` (API) y `1433` (base) tienen que estar libres.

### 1. Base de datos

Desde la raíz del repo:

```bash
cp .env.example .env
```

Completá `MSSQL_SA_PASSWORD` en `.env` (mínimo 8 caracteres, con 3 de estos 4: mayúsculas, minúsculas, números, símbolos). Después:

```bash
docker compose up -d db
docker compose ps        # esperá a que diga "healthy"
```

### 2. Secretos de la API

Van en user-secrets, fuera del repo. Reemplazá lo que está entre `<>`:

```bash
cd api
dotnet user-secrets set "ConnectionStrings:Default" "Server=localhost,1433;Database=TicketDesk;User Id=sa;Password=<la-de-tu-.env>;TrustServerCertificate=True" --project TicketDesk.Api
dotnet user-secrets set "Jwt:Key" "<texto-al-azar-de-32-caracteres-o-mas>" --project TicketDesk.Api
dotnet user-secrets set "Seed:DemoPassword" "<contraseña-de-demo-de-10-o-mas>" --project TicketDesk.Api
```

Sin `ConnectionStrings:Default` o sin `Jwt:Key` la API no arranca (y las migraciones tampoco corren). Sin `Seed:DemoPassword` no se crean los usuarios ni los tickets de demo.

### 3. Migraciones y API

```bash
dotnet tool restore
dotnet ef database update -p TicketDesk.Api
dotnet run --project TicketDesk.Api
```

Queda en `http://localhost:5234` (`/health` responde `Healthy`). En Development, al arrancar carga 5 sistemas, 7 usuarios y 12 tickets de demo.

### 4. Web

En otra terminal, desde la raíz:

```bash
cd web
npm ci
npm start
```

Abrí `http://localhost:4200`. El servidor de desarrollo manda `/api` a la API (`web/proxy.conf.json`), así que no hace falta CORS.

### Cuentas de demo

| Rol | Email |
|---|---|
| Cliente | `pablo.gimenez@paranasur.test` |
| Técnico | `tomas.rinaldi@ticketdesk.test` |
| Admin | `martin.acosta@ticketdesk.test` |

La contraseña es la que pusiste en `Seed:DemoPassword`, igual para todas. En desarrollo, los botones del login completan el email. Hay además dos técnicos y dos clientes (ver `api/TicketDesk.Api/Data/Seed.cs`).

La cookie de sesión es una por navegador. Para tener dos roles a la vez, usá perfiles distintos o una ventana normal y una de incógnito, no dos pestañas.

### Recrear la base antes de mostrarla

Los tickets de demo llevan fechas relativas al momento en que se cargaron, y los plazos más cortos son de 1 y 2 horas: al rato está casi todo vencido. El seed solo carga tickets si no hay ninguno, y no cambia la contraseña de usuarios que ya existen.

> **Atención:** estos comandos borran la base de `ConnectionStrings:Default` con todos sus datos (tickets, comentarios y usuarios creados a mano). Revisá que apunte a tu base local.

Con la API cortada (Ctrl+C):

```bash
cd api
dotnet ef database drop --force -p TicketDesk.Api
dotnet ef database update -p TicketDesk.Api
dotnet run --project TicketDesk.Api
```

## Decisiones técnicas

- **Signals para el estado de pantalla, RxJS para lo asíncrono.** El HTTP sale como Observable y se muestra con `toSignal`; `switchMap` descarta respuestas viejas.
- **Los filtros viven en la URL.** Se pueden compartir y sobreviven al F5.
- **La API en un solo proyecto, con carpetas por capa.** Sin repositorios genéricos sobre EF Core ni interfaces con una sola implementación.
- **Concurrencia.** La edición usa `RowVersion` (409 si alguien guardó antes); los comentarios bloquean el ticket con `UPDLOCK`; los cambios de usuarios se serializan con `sp_getapplock`.
- **Listados proyectados a DTO con `Select`**, con filtros, orden y paginación en SQL.

El modelo, los endpoints y los permisos están en [`docs/arquitectura.md`](docs/arquitectura.md).

## Seguridad

- Access token de 15 minutos solo en memoria. Refresh de 7 días en cookie `HttpOnly; Secure; SameSite=Strict`, guardado hasheado y rotado en cada uso; reusar uno viejo revoca la cadena.
- Todos los endpoints exigen sesión salvo los que dicen lo contrario. Un cliente que pide un ticket ajeno recibe el mismo 404 que uno inexistente. Las notas internas se filtran en la consulta.
- Límite de 5 intentos de login y 30 refresh por minuto y por IP.
- Contraseñas con `PasswordHasher` de ASP.NET Core. Un admin puede restablecer la de otro usuario: sus sesiones no se renuevan más (el access token ya emitido dura hasta 15 minutos).
- Headers de seguridad, `no-store` y cuerpos de hasta 64 KB en la API; errores como ProblemDetails, sin stack trace fuera de Development.
- CSP estricta para los scripts del front en `web/public/_headers` (formato de Cloudflare Pages; `ng serve` no la aplica).
- El CI corta si npm o NuGet informan una vulnerabilidad alta o crítica.
- Los secretos no están en el repo.

## Tests

| Parte | Cantidad | Qué son |
|---|---|---|
| API | 395 | xUnit, en su mayoría de integración: `WebApplicationFactory` contra un SQL Server real en Testcontainers |
| Web | 716, en 36 archivos | Vitest con jsdom: componentes, servicios, interceptors y rutas, con el HTTP simulado |

Los números salen de las corridas de GitHub Actions del 26/12/2026. No hay tests de punta a punta en navegador.

```bash
cd api && dotnet test          # necesita Docker
cd web && npm test
```

## Límites conocidos

- No está publicada: corre en local.
- Nadie puede cambiar su propia contraseña: la restablece un admin desde Usuarios. Un admin necesita a otro admin.
- Los sistemas afectados se cargan por seed; no tienen pantalla de administración.
- Un cambio de rol o una baja tarda hasta 15 minutos en notarse en los tickets (el rol viaja en el token). El ABM de usuarios y el borrado de tickets lo verifican en la base en el momento.
- Los refresh tokens vencidos no se borran nunca.
- Si la sesión vence al guardar un ticket o una respuesta, lo escrito se pierde al volver a entrar.
- Salir de un formulario con cambios sin guardar no pregunta. Salir con el guardado en curso no lo cancela.
- Filtrar, volver atrás, usar la barra lateral o achicar la ventana a menos de 1101 px descartan una respuesta sin enviar.
- La celda "Resuelto" del tablero abre los resueltos del sistema sin filtrar por período: puede mostrar más que el número.
- Buscar un usuario por email deja el email en la URL y en el historial.

## Estructura

```
api/      API ASP.NET Core y sus tests
web/      app Angular: core, shared, features
design/   prototipo estático y capturas de referencia
docs/     consigna, arquitectura, capturas y guion de entrevista
```

---

<sub>Proyecto de portfolio. Todos los nombres, empresas y tickets que aparecen en las capturas son datos de prueba.</sub>
