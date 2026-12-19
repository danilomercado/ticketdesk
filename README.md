<div align="center">

# TicketDesk

**Gestor de incidencias para sistemas en mantenimiento.**
El cliente carga, el técnico resuelve, el admin supervisa.

Angular 22 · ASP.NET Core (.NET 10) · EF Core · SQL Server · JWT

<img src="design/screens/tickets-1920.png" alt="Listado de tickets de TicketDesk" width="900">

</div>

---

## Qué hace

| Rol | Puede |
|---|---|
| **Cliente** | Cargar incidencias, seguir su estado y comentar en sus tickets. Cerrar un ticket resuelto. |
| **Técnico** | Ver todos los tickets, filtrarlos, tomarlos, cambiar el estado, asignar y comentar. |
| **Admin** | Todo lo anterior, borrar tickets, gestionar usuarios y ver el tablero por estado. |

- Login con JWT (token de acceso en memoria y refresh en cookie `HttpOnly`).
- Listado con filtros por estado, prioridad, sistema y texto, con paginación en el servidor.
- Detalle con historial de estados y comentarios.
- Tablero con la cantidad de tickets por estado y la carga por sistema.

## Diseño

<table>
<tr>
<td width="50%"><img src="design/screens/ticket-detail-1920.png" alt="Detalle de ticket"></td>
<td width="50%"><img src="design/screens/dashboard-1920.png" alt="Tablero de admin"></td>
</tr>
<tr>
<td><img src="design/screens/ticket-form-1920.png" alt="Formulario de ticket"></td>
<td><img src="design/screens/usuarios-1920.png" alt="ABM de usuarios"></td>
</tr>
</table>

La interfaz toma la señalética del subte: cada sistema que se mantiene es **una línea** con su color y su cartel, y el estado de un ticket es **la estación** de su recorrido (Abierto, En progreso, En espera, Resuelto, Cerrado). Se lee por posición y por texto, nunca solo por color. Diseñada sobre 1920×1080 y responsive hasta 360 px.

<p align="center"><img src="design/screens/login-1920.png" alt="Ingreso con el mapa de líneas" width="49%"> <img src="design/screens/tickets-390.png" alt="Listado en mobile" width="22%"> <img src="design/screens/ticket-detail-390.png" alt="Detalle en mobile" width="22%"></p>

- Prototipo navegable: [`design/index.html`](design/index.html)
- Sistema visual (tokens, tipografía, movimiento, accesibilidad): [`DESIGN.md`](DESIGN.md)

## Stack

| Parte | Tecnología |
|---|---|
| Front | Angular 22 standalone y zoneless, signals, Reactive Forms, RxJS, SCSS propio |
| Back | ASP.NET Core Web API (.NET 10) con controllers |
| Datos | Entity Framework Core + SQL Server 2022 |
| Auth | JWT + refresh token rotativo en cookie `HttpOnly` |
| Tests | Vitest (front) · xUnit + Testcontainers (back) |
| CI | GitHub Actions |

## Levantarlo en local

> Requisitos: Node LTS, .NET 10 SDK y Docker.

```bash
# 1. Base de datos
cp .env.example .env
docker compose up -d db

# 2. API
cd api
dotnet user-secrets set "Jwt:Key" "<una clave de 32+ caracteres>" --project TicketDesk.Api
dotnet ef database update -p TicketDesk.Api
dotnet run --project TicketDesk.Api

# 3. Web (en otra terminal)
cd web
npm ci
npm start   # http://localhost:4200
```

## Estructura

```
api/      API ASP.NET Core y sus tests
web/      app Angular (core, shared, features)
design/   prototipo estático y capturas
docs/     consigna, arquitectura y decisiones
```

## Estado del proyecto

El diseño está terminado; el desarrollo sigue el plan por fases de [`PLAN.md`](PLAN.md). Decisiones de arquitectura, endpoints y permisos en [`docs/arquitectura.md`](docs/arquitectura.md).

---

<sub>Proyecto de portfolio de Danilo Mercado. Todos los nombres, empresas y tickets que aparecen son datos de prueba.</sub>
