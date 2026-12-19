# TicketDesk · Diseño

Fuente de verdad visual. El prototipo navegable está en `design/` (abrí `design/index.html`). Base de diseño **1920×1080**, responsive de 360 px a 2560 px.

En el prototipo los estilos están en capas: `tokens.css` (tokens) → `app.css` (componentes base) → `subte.css` (la dirección actual, se aplica con `body.subte`). En Angular (T3.1) se consolidan en un solo set de tokens y estilos: no se arrastran las capas.

## Modo y escena
Pantalla de trabajo (modo *Operate*): el técnico la tiene abierta todo el día en un monitor de oficina, con luz de día. Tema claro, densidad media. La personalidad está en la señalética, no en decoración.

## Mundo: Subte
La señalética del subte de Buenos Aires. Cada **sistema** que se mantiene es una **línea** con su color y su cartel; el **estado** de un ticket es la **estación** en la que está su recorrido.

1. **Barra negra arriba** (`#111`) con la marca, la navegación en píldoras y el usuario. El ítem activo va en amarillo cartel `#ffd400` con texto negro. No hay riel lateral.
2. **Líneas por sistema** (código en una píldora del color de la línea):

| Sistema | Código | Token | Texto encima |
|---|---|---|---|
| Facturación | FACT | `--ln-fact #00a5d9` | negro `#111` (`--l-ink`), el blanco no da contraste |
| Legajos | RRHH | `--ln-rrhh #e2231a` | blanco |
| Stock y depósitos | STK | `--ln-stk #1b5fae` | blanco |
| Portal de clientes | PORT | `--ln-port #00855f` | blanco |
| Tesorería | TES | `--ln-tes #7a2a8f` | blanco |

   En el HTML el color llega por la variable `--l` (y `--l-ink` cuando hace falta texto oscuro); `shell.js > paintLines()` la setea según `data-sys`.
3. **Firma: el recorrido.** Los 5 estados son 5 estaciones de una línea, en orden: Abierto, En progreso, En espera, Resuelto, Cerrado. La estación actual lleva halo amarillo. Chica en cada fila (`.tab-ruler`), grande en el detalle (`.ruler`, `--done` = estaciones recorridas), y en el tablero los totales por estado con números enormes (`.carriage`).
4. **Tipografía**: Barlow Condensed (600–800) para títulos, números grandes y carteles; Barlow (400–700) para la UI. Cifras tabulares (`.num`) en fechas y conteos. Mono solo para identificadores (CUIT, número de ticket en texto corrido).
5. **Formas**: botones, inputs y selects en píldora; paneles sin caja, separados por una línea negra de 4 px arriba (como el borde de un cartel).

## Estados y prioridades
| Estado | Token | Prioridad | Token |
|---|---|---|---|
| Abierto | `--st-abierto #2f5aa8` | Baja | `--pr-baja #5c6965` |
| En progreso | `--st-progreso #1d5c50` | Media | `--pr-media #765e00` |
| En espera | `--st-espera #8a5a00` | Alta | `--pr-alta #a84f10` |
| Resuelto | `--st-resuelto #2c7a43` | Crítica | `--pr-critica #b02c26` |
| Cerrado | `--st-cerrado #5f6d69` | | |

Regla: estado y prioridad **siempre** con texto, más posición (estación) o cantidad de barras (prioridad). Nunca solo color. El color de línea identifica el sistema, nunca el estado.

## Componentes
Barra superior, barra de pestañas mobile, filtro de líneas (`.lines`, botones `aria-pressed`), vistas segmentadas, botón (primario negro, secundario, ghost, peligro, ícono), input, select, textarea, selector de línea (`.line-pick`), prioridad en tarjetas de radio, checkbox, tabla con orden y paginación, badge de rol, avatar con iniciales, panel, alerta, esqueleto, vacío, sin resultados, diálogo (`<dialog>` con `showModal`), toast. Íconos: Lucide (trazo 1.75).

## Accesibilidad
- Contraste AA en texto; controles con borde `--c-control #7f8d88` (3.5:1). FACT con texto oscuro (6.6:1).
- Foco visible: contorno amarillo de 3 px en líneas, el del sistema en el resto. Skip link al contenido.
- Objetivos táctiles de 44 px con puntero grueso.
- Textos: verbos concretos ("Crear ticket", "Desactivar usuario"), errores con qué pasó y cómo seguir.

## Movimiento
- Presión de botón: `scale(0.97)`, 140 ms, `cubic-bezier(0.23, 1, 0.32, 1)`.
- Hover y colores: 180 ms `ease`. Diálogo y toast: 240–400 ms de entrada.
- Nada animado en acciones de teclado ni en la carga. `prefers-reduced-motion` apaga el movimiento.

## Responsive
- ≥ 1600 px: paneles laterales más anchos (detalle 380 px, usuarios 400 px). Contenido hasta 1680 px.
- 901–1280 px: el filtro de líneas pasa a 3 columnas.
- ≤ 1024 px: detalle en una columna, con estado y asignado como selects rápidos arriba.
- ≤ 900 px: barra superior compacta + barra de pestañas abajo; la tabla de tickets pasa a filas apiladas.
- ≤ 600 px: vistas a lo ancho, tablero en grilla de 3, en la línea chica solo se nombra la estación actual.
- Verificado en 390, 768, 1280 y 1920 px sin scroll horizontal.

## Capturas de referencia
Una por pantalla y ancho, de página completa, en `design/screens/`: `<pantalla>-1920.png` (escritorio), `<pantalla>-768.png` (tablet) y `<pantalla>-390.png` (mobile, a 2x). Pantallas: `login`, `tickets`, `ticket-detail`, `ticket-form`, `dashboard`, `usuarios`, `estados`. La implementación en Angular tiene que coincidir con ellas; ante una duda de medida, manda el HTML/CSS del prototipo.
