# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack
Definido por la consigna de Danilo: Angular 22 (standalone, SCSS) en `web/`, ASP.NET Core Web API + EF Core + SQL Server en `api/`, JWT. Sin librería de componentes (decisión: SCSS propio con tokens, para que el proyecto muestre Angular y no una librería).

## Users
- **Cliente**: persona de una empresa que usa un sistema en mantenimiento. Carga incidencias cuando algo falla y quiere saber en qué estado están sin tener que llamar.
- **Técnico**: toma tickets, cambia el estado, comenta. Pasa el día en el listado; necesita escanear rápido prioridad, estado, sistema y antigüedad.
- **Admin**: ve todo, gestiona usuarios (ABM) y mira el tablero con la cantidad de tickets por estado.

## Product Purpose
TicketDesk es un gestor de incidencias y mejoras sobre sistemas en mantenimiento: cliente carga, técnico resuelve, admin supervisa. Es un proyecto de portfolio para entrevistas técnicas de Angular; éxito = la app funciona de punta a punta y Danilo puede recorrer el código en 5 minutos y explicar cada decisión.

## Positioning
Pegado al trabajo real de mantenimiento de sistemas (tipo SBI): cada ticket pertenece a un *sistema afectado*, y ese eje (qué sistema está sufriendo) es tan importante como el estado.

## Operating Context
- Uso en oficina, escritorio, horario laboral, pantalla de notebook o monitor; el técnico lo tiene abierto todo el día. Mobile se usa para consultar y cargar rápido (supuesto).
- Flujo de estados: Abierto → En progreso → En espera (del cliente) → Resuelto → Cerrado (supuesto: la consigna no fija los estados).
- Prioridades: Baja, Media, Alta, Crítica (supuesto).

## Capabilities and Constraints
- Login con JWT y tres roles (Cliente, Técnico, Admin).
- ABM y detalle de tickets: título, descripción, prioridad, estado, sistema afectado, asignado a.
- Listado con filtros por estado, prioridad y texto; paginación en el servidor.
- Comentarios por ticket con fecha y autor.
- Admin: ABM de usuarios y tablero con cantidad de tickets por estado.
- Sin adjuntos, sin notificaciones por mail, sin SLA en la v1 (supuesto, fuera de la consigna).

## Brand Commitments
Ninguna marca previa. Danilo pidió: moderno y minimalista.

## Evidence on Hand
No hay datos reales. Todo dato de ejemplo (sistemas, clientes, tickets) es inventado y debe verse como dato de prueba; no inventar clientes reales de SBI ni de AlaskNet.

## Product Principles
1. El técnico escanea antes de leer: estado, prioridad y sistema se distinguen sin abrir el ticket.
2. Cada rol ve solo lo suyo; la interfaz nunca ofrece una acción que el back va a rechazar.
3. Simple de explicar en una entrevista: patrones estándar de Angular, nada mágico.
4. Los estados vacío, carga y error están diseñados, no olvidados.

## Accessibility & Inclusion
WCAG 2.1 AA: contraste, foco visible, navegación por teclado. El estado nunca se comunica solo con color (siempre texto + forma).
