# TicketDesk · Diseño

Fuente de verdad visual. El prototipo navegable está en `design/` (abrí `design/index.html`); los tokens en `design/tokens.css` se copian tal cual a `web/src/styles/_tokens.scss`.

## Modo y escena
Pantalla de trabajo (modo *Operate*): el técnico la tiene abierta todo el día en una notebook o monitor de oficina, con luz de día. Por eso tema claro, densidad media y nada que distraiga de la tarea. La marca vive en los detalles, no en decoración.

## Mundo
El programa de diseño de Olivetti y la máquina Lettera 22. Aporta solo cuatro cosas:
1. **Paleta**: verde de carcasa en el riel de navegación (`--c-rail #a9cfc3`), primario verde máquina (`--c-primary #1d5c50`), fondo frío apenas verde (`--c-ground #eef2ef`), rojo Valentine para lo crítico y destructivo.
2. **Tipografía**: Archivo (grotesca) para toda la UI, escala fija 12/13/14/16/20/24/32 px, con cifras tabulares (`.num`) en fechas y conteos. JetBrains Mono (`.mono`) solo para identificadores: número de ticket, código de sistema, CUIT.
3. **Densidad**: de manual técnico. Filas de ~56 px, cuerpo de 14 px, radios chicos (4/6/10 px), sombras mínimas.
4. **Firma: la regla del tabulador.** Los 5 estados del ticket son 5 topes; el carro (marca gruesa) se para en el estado actual. Chica en cada fila (`.tab-ruler`), grande en el detalle (`.ruler`), y como tablero de conteos en el panel de admin (`.board-ruler`).

La navegación, los controles y el layout son los estándar de una app web: riel lateral + contenido en desktop, barra superior + barra inferior en mobile, tablas, selects, botones.

## Estados y prioridades
| Estado | Token | Prioridad | Token |
|---|---|---|---|
| Abierto | `--st-abierto #2f5aa8` | Baja | `--pr-baja #5c6965` |
| En progreso | `--st-progreso #1d5c50` | Media | `--pr-media #765e00` |
| En espera | `--st-espera #8a5a00` | Alta | `--pr-alta #a84f10` |
| Resuelto | `--st-resuelto #2c7a43` | Crítica | `--pr-critica #b02c26` |
| Cerrado | `--st-cerrado #5f6d69` | | |

Regla: el estado y la prioridad **siempre** llevan texto, más posición (regla) o cantidad de barras (prioridad). Nunca solo color.

## Componentes
Botón (primario, secundario, ghost, peligro, ícono; tamaños 36/30 px), input, select, textarea, radio en tarjeta, checkbox, chip de filtro, tabs de vista, tabla con orden y paginación, badge de rol, código de sistema (`FACT`), avatar con iniciales, panel, alerta, esqueleto de carga, estado vacío, diálogo de confirmación (`<dialog>`), toast. Íconos: Lucide (trazo 1.75).

## Movimiento
- Presión de botón: `scale(0.97)`, 140 ms, `cubic-bezier(0.23, 1, 0.32, 1)`.
- Hover y colores: 180 ms `ease`. Diálogo y toast: 240–400 ms de entrada.
- Nada animado en acciones de teclado ni en la carga de página. `prefers-reduced-motion` apaga el movimiento.

## Responsive
- ≤ 900 px: el riel pasa a barra superior + barra de pestañas abajo; la tabla de tickets pasa a filas apiladas (número + prioridad, título, estado + fecha).
- ≤ 1024 px: el detalle pasa a una columna.
- Probar en 375, 768, 1024 y 1440 px.

## Accesibilidad
Contraste AA verificado en todos los pares de texto (texto terciario 5.4:1 sobre blanco). Bordes de controles con `--c-control #7f8d88` (3.5:1, WCAG 1.4.11); `--c-line-strong` queda solo para separadores. En pantallas táctiles los controles miden al menos 44 px. Enlace "Saltar al contenido" al inicio. Los diálogos se abren con `showModal()` (atrapa el foco y cierra con Escape) y devuelven el foco al botón que los abrió. Las vistas del listado son botones con `aria-pressed`, no tabs. Foco visible (`--c-focus`), labels reales, `aria-sort` en columnas ordenables, `aria-live` en los chips de filtros, `role="alert"` en errores.

## Textos
Los botones nombran la acción y la acción mantiene su nombre en todo el flujo ("Crear ticket" → aviso "Ticket #1291 creado"). Los errores dicen qué pasó y cómo seguir, sin disculparse. Los diálogos de confirmación nombran las dos salidas ("Eliminar ticket" / "Conservar ticket"). Nada de cadenas con puntos medios ("A · B · C"): se escribe la frase.

## Qué no hacer
Degradés, glassmorphism, sombras grandes, tarjetas de métricas con ícono en círculo, emojis como íconos, animaciones de entrada en cada elemento, colores de estado sin texto.
