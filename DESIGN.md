# TicketDesk · Diseño

Fuente de verdad visual. El prototipo navegable está en `design/` (abrí `design/index.html`). Base de diseño **1920×1080**, responsive de 360 px a 2560 px. Tokens y componentes en `design/app.css`; navegación por rol y datos de prueba en `design/shell.js`.

## Modo y escena
Herramienta de trabajo (modo *Operate*). El técnico la tiene abierta todo el día y su trabajo es vaciar una cola: ver qué está por vencer, abrirlo, responder y cambiar el estado. El diseño sigue los patrones que ya conoce de las herramientas de soporte (Zendesk, Front, Linear): nada de metáforas, densidad media y todo a un clic o una tecla.

## La pantalla principal: la bandeja
Tres columnas desde 1280 px:
1. **Vistas** (240 px): Activos del equipo, Asignados a mí, Sin asignar, Vencidos (con la cantidad en rojo), Esperando al cliente, Resueltos; después los sistemas con su cantidad; y para Admin, Tablero y Usuarios. El cliente ve solo sus vistas (Abiertos, Esperan mi respuesta, Resueltos).
2. **Lista**: búsqueda, filtros como chips y filas de dos líneas (número, título; sistema, cliente) con el asignado, el tiempo de espera, la prioridad y el estado. Ordenada por urgencia.
3. **Ticket abierto**: cabecera con acciones (estado, asignado, marcar resuelto), propiedades, conversación y caja de respuesta con "Responder al cliente" o "Nota interna".

## Firma: tiempo sin respuesta
Cada ticket activo muestra cuánto hace que el cliente espera respuesta, contra el plazo de su prioridad: **Crítica 1 h, Alta 2 h, Media 1 día, Baja 3 días**. Una barrita de 36 px se llena; al 75 % pasa a ámbar (`--warn`) y al vencer a rojo (`--late`) con la palabra "vencido". Es lo que ordena la bandeja y lo que mide el tablero.

## Color
| Token | Valor | Uso |
|---|---|---|
| `--ground` | `#f4f4f2` | Fondo de la app y columnas secundarias |
| `--surface` | `#ffffff` | Lista, ticket, paneles |
| `--ink` / `--ink-2` / `--ink-3` | `#17191e` / `#4a4f58` / `#676c76` | Texto, primario (botón negro), texto secundario |
| `--line` / `--control` | `#e2e2de` / `#8a8f98` | Divisores / borde de controles (3.25:1) |
| `--accent` / `--select` | `#2f55d4` / `#e9eefc` | Solo foco, fila seleccionada y "Al cliente" |
| `--late` | `#b4232a` | Vencido, prioridad crítica, acciones destructivas |
| `--warn` | `#8a5a00` | Por vencer y notas internas |

Estados (punto + texto, siempre): Abierto `#2f5aa8`, En progreso `#6a3fb5`, En espera `#8a5a00`, Resuelto `#2c7a43`, Cerrado `#5f6670`.
Prioridad (etiqueta con texto): Crítica rellena en rojo, Alta con borde rojo, Media neutra, Baja con borde punteado.

## Tipografía
IBM Plex Sans para la interfaz, escala fija 12 / 13 / 14 / 16 / 20 / 28 px. IBM Plex Mono para números de ticket, códigos de sistema (`FACT`) y tiempos, para que las columnas alineen. Cifras tabulares (`.num`) en fechas y conteos.

## Componentes
Barra lateral de vistas, barra superior y pestañas (mobile), botón (primario negro, secundario, ghost, peligro, ícono), input, select, textarea, búsqueda con atajo `/`, chips de filtro, segmentado, fila de ticket, estado, prioridad, tiempo de espera, avatar con iniciales (punteado = sin asignar), rol, panel, tabla con paginador, matriz con intensidad, barras de carga, alerta, esqueleto, vacío, sin resultados, diálogo (`<dialog>` con `showModal`), toast. Íconos: Lucide, trazo 1.75.

## Teclado
J / K o las flechas moverse en la lista, A asignarme, E cambiar estado, R responder, / buscar. Las letras y / se pueden apagar desde el pie de la lista. Los atajos no actúan mientras se escribe en un campo. Las acciones de teclado no se animan.

## Movimiento
- Presión de botón: `scale(0.97)`, 140 ms, `cubic-bezier(0.23, 1, 0.32, 1)`.
- Hover y color: 150 ms `ease`. Diálogo y toast: hasta 240 ms de entrada.
- Esqueleto con brillo lineal. `prefers-reduced-motion` apaga todo.

## Accesibilidad
- Contraste AA verificado: texto secundario 5.27:1 sobre blanco y 4.54:1 sobre la fila seleccionada; ámbar 5.93:1; rojo 6.53:1.
- Foco visible en todo (2 px `--accent`). Salto al contenido. Lista con `role="listbox"` y `aria-selected`.
- Objetivos de 44 px con puntero grueso. Estado y prioridad nunca solo por color.
- Textos: verbos concretos ("Crear ticket", "Responder y pasar a En espera", "Desactivar usuario"); errores con qué pasó y cómo seguir.

## Responsive
- ≥ 1700 px: columnas laterales más anchas (detalle 380 px, panel de usuario 420 px).
- 1280 a 1440 px: lista y ticket se angostan; las propiedades del ticket pasan a 2 × 2.
- 1100 a 1280 px: la barra de vistas pasa a íconos; el tablero y el formulario a una columna.
- < 1100 px: solo la lista; la fila abre el ticket en su página. Login sin la columna ilustrativa.
- < 760 px: barra superior + pestañas abajo, filas en 4 líneas, tablas apiladas.
- Verificado en 390, 768, 1280 y 1920 px sin scroll horizontal.

## Capturas de referencia
Una por pantalla y ancho, de página completa, en `design/screens/`: `<pantalla>-1920.png`, `<pantalla>-1280.png`, `<pantalla>-768.png` y `<pantalla>-390.png` (mobile a 2x). Pantallas: `login`, `tickets`, `ticket-detail`, `ticket-form`, `dashboard`, `usuarios`, `estados`. La implementación en Angular tiene que coincidir con ellas; ante una duda de medida, manda el HTML/CSS del prototipo.
