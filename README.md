<div align="center">

<img src="design/screens/login-1920.png" alt="TicketDesk: pantalla de ingreso con el mapa de líneas de cada sistema" width="100%">

# TicketDesk

**Gestor de incidencias para sistemas en mantenimiento.**
El cliente carga, el técnico resuelve, el admin supervisa.

![Angular](https://img.shields.io/badge/Angular-22-111?logo=angular&logoColor=ffd400)
![.NET](https://img.shields.io/badge/.NET-10-111?logo=dotnet&logoColor=ffd400)
![SQL Server](https://img.shields.io/badge/SQL%20Server-2022-111?logo=microsoftsqlserver&logoColor=ffd400)
![JWT](https://img.shields.io/badge/auth-JWT-111?logo=jsonwebtokens&logoColor=ffd400)

</div>

---

## La idea

Cada sistema que se mantiene es **una línea de subte**, con su color y su cartel: `FACT` Facturación, `RRHH` Legajos, `STK` Stock y depósitos, `PORT` Portal de clientes, `TES` Tesorería. El estado de un ticket es **la estación** de su recorrido:

**Abierto → En progreso → En espera → Resuelto → Cerrado**

La estación actual lleva el halo amarillo del cartel. El color dice qué sistema es; el estado se lee por posición y por texto, nunca solo por color.

## Qué hace

| Rol | Puede |
|---|---|
| **Cliente** | Cargar incidencias, seguir su estado y comentar en sus tickets. Cerrar un ticket resuelto. |
| **Técnico** | Ver todos los tickets, filtrarlos, tomarlos, cambiar el estado, asignar y comentar. |
| **Admin** | Todo lo anterior, borrar tickets, gestionar usuarios y ver el tablero por estado. |

- Login con JWT (token de acceso en memoria y refresh en cookie `HttpOnly`).
- Listado con filtros por sistema, estado, prioridad y texto, con paginación en el servidor.
- Detalle con recorrido de estados, actividad y comentarios.
- Tablero con tickets por estado, críticos sin resolver y carga por sistema.

## Pantallas

Diseñadas sobre **1920×1080** y responsive hasta 360 px.

### Listado de tickets
<img src="design/screens/tickets-1920.png" alt="Listado de tickets con filtro por línea, vistas y tabla" width="100%">

### Detalle del ticket
<img src="design/screens/ticket-detail-1920.png" alt="Detalle de ticket con el recorrido de estaciones, descripción y actividad" width="100%">

### Tablero (admin)
<img src="design/screens/dashboard-1920.png" alt="Tablero con totales por estado, críticos y carga por sistema" width="100%">

<table>
<tr>
<td width="50%"><b>Nuevo ticket</b><br><img src="design/screens/ticket-form-1920.png" alt="Formulario de alta con selector de línea y prioridad"></td>
<td width="50%"><b>Usuarios (admin)</b><br><img src="design/screens/usuarios-1920.png" alt="ABM de usuarios con panel de edición"></td>
</tr>
<tr>
<td><b>Estados de la interfaz</b><br><img src="design/screens/estados-1920.png" alt="Carga, vacío, sin resultados, errores, confirmación y aviso"></td>
<td><b>Tablet (768 px)</b><br><img src="design/screens/tickets-768.png" alt="Listado en tablet"></td>
</tr>
</table>

### En el celular

<p align="center">
<img src="design/screens/login-390.png" alt="Ingreso en mobile" width="19%">
<img src="design/screens/tickets-390.png" alt="Listado en mobile" width="19%">
<img src="design/screens/ticket-detail-390.png" alt="Detalle en mobile" width="19%">
<img src="design/screens/dashboard-390.png" alt="Tablero en mobile" width="19%">
<img src="design/screens/ticket-form-390.png" alt="Formulario en mobile" width="19%">
</p>

Todas las capturas, por pantalla y por ancho (1920, 768 y 390), están en [`design/screens/`](design/screens). El prototipo navegable es [`design/index.html`](design/index.html) y el sistema visual (colores, tipografía, movimiento, accesibilidad) está en [`DESIGN.md`](DESIGN.md).

## Stack

| Parte | Tecnología |
|---|---|
| Front | Angular 22 standalone y zoneless, signals, Reactive Forms, RxJS, SCSS propio |
| Back | ASP.NET Core Web API (.NET 10) con controllers |
| Datos | Entity Framework Core + SQL Server 2022 |
| Auth | JWT + refresh token rotativo en cookie `HttpOnly` |
| Tests | Vitest (front), xUnit + Testcontainers (back) |
| CI | GitHub Actions |

## Estructura

```
api/      API ASP.NET Core y sus tests          (Fase 1 en adelante)
web/      app Angular: core, shared, features   (Fase 1 en adelante)
design/   prototipo estático y capturas de referencia
docs/     consigna y arquitectura
```

## Estado del proyecto

El diseño está terminado. El desarrollo sigue el plan por fases de [`PLAN.md`](PLAN.md), y la próxima tarea es T1.1 (proyecto API con calidad y CI). Las instrucciones para levantarlo en local se suman cuando exista el código. Las decisiones de arquitectura, los endpoints y los permisos están en [`docs/arquitectura.md`](docs/arquitectura.md).

---

<sub>Proyecto de portfolio. Todos los nombres, empresas y tickets que aparecen en las capturas son datos de prueba.</sub>
