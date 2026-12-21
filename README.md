<div align="center">

<img src="design/screens/tickets-1920.png" alt="TicketDesk: bandeja con la lista de tickets y el ticket abierto al costado" width="100%">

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
| **Cliente** | Cargar incidencias, seguir su estado y comentar en sus tickets. Cerrar un ticket resuelto. |
| **Técnico** | Ver todos los tickets, filtrarlos, tomarlos, cambiar el estado, asignar y comentar. |
| **Admin** | Todo lo anterior, borrar tickets, gestionar usuarios y ver el tablero por estado. |

- Login con JWT (token de acceso en memoria y refresh en cookie `HttpOnly`).
- Listado con filtros por sistema, estado, prioridad y texto, con paginación en el servidor.
- Bandeja con vista previa, respuestas al cliente, notas internas y atajos de teclado.
- Tablero con vencidos, tickets por estado y sistema, y carga por técnico.

## Pantallas

Diseñadas sobre **1920×1080** y responsive hasta 360 px.

### Detalle del ticket
<img src="design/screens/ticket-detail-1920.png" alt="Detalle de ticket con la conversación, notas internas y datos" width="100%">

### Tablero (admin)
<img src="design/screens/dashboard-1920.png" alt="Tablero con vencidos, tickets por estado y sistema, y carga por técnico" width="100%">

<table>
<tr>
<td width="50%"><b>Nuevo ticket</b><br><img src="design/screens/ticket-form-1920.png" alt="Formulario de alta de ticket"></td>
<td width="50%"><b>Usuarios (admin)</b><br><img src="design/screens/usuarios-1920.png" alt="ABM de usuarios con panel de edición"></td>
</tr>
<tr>
<td><b>Estados de la interfaz</b><br><img src="design/screens/estados-1920.png" alt="Carga, vacío, sin resultados, errores, confirmación y aviso"></td>
<td><b>Ingresar</b><br><img src="design/screens/login-1920.png" alt="Pantalla de ingreso"></td>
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

Todas las capturas, por pantalla y por ancho (1920, 1280, 768 y 390), están en [`design/screens/`](design/screens). El prototipo navegable es [`design/index.html`](design/index.html) y el sistema visual (colores, tipografía, movimiento, accesibilidad) está en [`DESIGN.md`](DESIGN.md).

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
