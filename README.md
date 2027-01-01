# Radar Editorial — Tu diario personal sin ruido

Diario web **local-first** en español armado alrededor de **6 secciones**, con foco en **Chile y Latinoamérica**, **Bolsa y Reportes de Ganancias (Wall Street + Bolsa de Santiago IPSA)**, **canales de YouTube**, **Modo Artículo Limpio** y acceso desde el **celular en tu red Wi-Fi (PWA + QR)**.

Está pensado para curar noticias en palabras simples usando un *skill* de **Antigravity** (sin claves API externas ni Ollama) y guardar todo localmente en SQLite.

---

## Secciones y fuentes activas

1. **Actualidad (Chile y Mundo):** El País Chile, Cooperativa, CIPER Chile, Ex-Ante, The Clinic, BBC Mundo, DW Español y YouTube *VisualPolitik*.
2. **Bolsa y Mercados:** Investing.com ES (*Ganancias*, *Bolsa*, *Análisis*), Bolsa de Santiago / IPSA (Google News Chile), Seeking Alpha *Earnings*, CNBC *Earnings*, Nasdaq *Earnings* y noticias dinámicas de Yahoo Finance según tu Watchlist.
3. **Economía y Finanzas:** Diario Financiero, Chocale y El País Economía.
4. **Tecnología e IA:** FayerWayer, Xataka, Wired en Español, Hipertextual y YouTube *Dot CSV*.
5. **Ciencia y Salud:** El País Ciencia, El País Salud y YouTube *En Pocas Palabras – Kurzgesagt*.
6. **Cultura, Juegos y Deportes:** RedGol, AS Chile, Espinof, VidaExtra y El País Cultura.

---

## Novedades principales (Wave 4)

- **Bolsa y horarios en vivo:** Badges de estado (**Abierta**, **Pre-mercado**, **Post-mercado**, **Cerrada**) para **Wall Street (NY)** y **Bolsa de Santiago (CL)**, según un calendario propio de feriados y cierres anticipados, minigráficos de los últimos 10 cierres válidos (rango `1mo` en Yahoo Finance con 1 reintento ante `429`/`5xx`; en Santiago se usan barras por hora porque los cierres diarios llegan atrasados), aviso *"Dato del…"* cuando el último precio tiene más de una semana, tarjeta **Pulso de hoy en tu Watchlist** (conteo alza/baja + mayor alza y mayor baja) y ficha por acción con **Rango de 52 semanas**, **Rango del día** y **Volumen**.
- **Agrupación inteligente por evento:** Además de deduplicar por URL canónica, agrupa artículos de distintos medios dentro de la misma sección y ventana de 48 horas (similitud Jaccard y coeficiente de solapamiento), guardando `articleTitle` por fuente para comparar titulares dentro del lector.
- **Búsqueda global (`⌘K` / `/`):** Modal instantáneo que busca en **todas tus ediciones pasadas** y en tus **noticias guardadas y notas** usando SQLite (`LIKE` seguro con `ESCAPE`).
- **Lector limpio con subrayados y progreso:** Barra de progreso de lectura fija arriba, bloque *"Cobertura en X medios"*, y selección de cualquier frase dentro del **Modo Artículo Limpio** para guardarla en un clic dentro de *"Mis notas"* (mostrada como cita destacada en la lista de guardadas).
- **Respaldo e importación OPML:** Exporta o importa tu lista completa de fuentes y canales en formato estándar **OPML 2.0** agrupado por las 6 secciones.
- **Seguridad SSRF endurecida:** Validación de IPs privadas IPv4/IPv6 (incluyendo `::ffff:` decimal y hex), resolución DNS previa (`dns.lookup`) y seguimiento manual de hasta 4 redirecciones en `server/reader.ts`.
- **Acceso protegido en la red local:** tu computador entra directo; cualquier otro aparato necesita la clave incluida en el QR (se guarda en `data/access-key.txt`; para cambiarla, borra ese archivo y reinicia). La app solo responde a sus propias direcciones y rechaza cambios iniciados desde otros sitios web. Si la abres con otro nombre (por ejemplo, un dominio de Tailscale), agrégalo en `RADAR_HOSTS`, separado por comas.
- **PWA y experiencia editorial:** Progreso *"Leídas X/Y"*, doble filete editorial en cabecera, animaciones suaves (respetando `prefers-reduced-motion`), tema oscuro persistente en `localStorage` y caché *network-first* en `sw.js` para seguir abriendo la última edición sin señal.

---

## Arquitectura y flujo de datos

```mermaid
flowchart LR
  A["Fuentes RSS + YouTube + Google News"] --> B["Colectores y Clustering (server/collectors, scoring.ts)"]
  M["Yahoo Finance 1mo + Estado Bolsas (server/markets.ts)"] --> E["API Express (server/index.ts)"]
  B --> C["SQLite WAL nativo (node:sqlite)"]
  C <--> D["Curación vía Skill Antigravity (.agents/skills)"]
  C --> E
  E --> F["Frontend React 19 + Vite 6 + Tailwind v4 + PWA"]
  F --> G["Navegador local y Celular en Wi-Fi (QR)"]
```

**Stack principal:**
- **Runtime / Backend:** Node.js `>= 22.5` (ESM), `node:sqlite` (`DatabaseSync` en modo WAL), Express 4, TypeScript, `cheerio`, `fast-xml-parser`, `@mozilla/readability`, `linkedom` y `qrcode`.
- **Frontend:** React 19, Vite 6, Tailwind CSS v4, `lucide-react` y PWA (`manifest.webmanifest`, `icon.svg`, `sw.js` `v2`).
- **Curación IA sin API keys:** Workflow por CLI (`collect` → `export-pending` → edición curada por el agente → `import-edition`).

---

## Mapa de carpetas

```text
radar-editorial/
├── .agents/skills/radar-editorial/  # Skill para curar ediciones desde Antigravity
├── data/                            # Datos locales en runtime (ignorado en git salvo .gitkeep)
├── server/
│   ├── collectors/                  # Colectores RSS, YouTube, Google News y Yahoo Watchlist
│   ├── access.ts                    # Clave para otros aparatos y protección de la API local
│   ├── calendar.ts                  # Feriados y cierres anticipados de NY y Santiago
│   ├── cli.ts                       # Comandos collect, export-pending e import-edition
│   ├── db.ts                        # SQLite (editions, items, saved, article_cache, search, highlights)
│   ├── index.ts                     # Servidor Express (0.0.0.0:4173) y API REST
│   ├── markets.ts                   # Cotizaciones 1mo, sparklines 10d, horarios de bolsas y noticias
│   ├── opml.ts                      # Exportación e importación OPML 2.0 por sección
│   ├── paths.ts                     # Rutas del proyecto y archivos en data/
│   ├── profile.ts                   # Perfil por defecto, feeds y watchlist (18 símbolos)
│   ├── reader.ts                    # Modo Artículo Limpio (Readability, sanitización y guard SSRF/DNS)
│   ├── scoring.ts                   # Canonicalización, clustering por evento y puntaje por reglas
│   └── youtube.ts                   # Resolución de canales YouTube (@handle o URL)
├── shared/
│   └── types.ts                     # Tipos compartidos entre servidor y frontend
├── tests/
│   └── core.test.ts                 # Pruebas unitarias (26 tests)
├── tts/                             # Base pausada para Fase 2 (scripts Python de Piper TTS)
└── web/
    ├── public/                      # PWA (manifest, ícono SVG, service worker v2)
    └── src/
        ├── components/              # MarketStrip, BolsaDashboard, GlobalSearchModal, ReaderDrawer, etc.
        ├── lib/sections.ts          # Metadatos visuales y formateadores (volumen, bolsas, precios)
        ├── api.ts                   # Cliente HTTP hacia la API local
        └── App.tsx                  # Navegación principal, atajos ⌘K y progreso de lectura
```

> **Nota sobre `tts/`:** Contiene scripts de una prueba inicial de voz offline (*Piper TTS*). La **Fase 2 de Audio** está pausada para reemplazar esa voz por una opción más natural (ej. voces neurales en español chileno o guion conversacional a 2 voces).

---

## Endpoints principales de la API

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/editions` | Lista ediciones guardadas (cacheada *network-first* por `sw.js`). |
| `GET` | `/api/editions/:id` | Detalle de una edición con todas sus noticias y claves. |
| `POST` | `/api/collect` | Recolecta fuentes RSS/YouTube y crea una edición sin curar. |
| `GET` | `/api/search?q=...` | Búsqueda global en ediciones pasadas, noticias guardadas y notas. |
| `PATCH` | `/api/items/:id/read` | Marca o desmarca una noticia como leída. |
| `GET` | `/api/items/:id/article` | Extrae y cachea el Modo Artículo Limpio (`?refresh=1` fuerza recarga). |
| `GET` | `/api/markets` | Cotizaciones, rango 52 sem, volumen, sparklines 10d y estado de NY/Santiago. |
| `POST` | `/api/markets/watchlist` | Valida y agrega un símbolo (detecta `.SN` si corresponde). |
| `DELETE` | `/api/markets/watchlist/:symbol` | Quita un símbolo de la Watchlist. |
| `GET` | `/api/markets/ticker-news/:symbol` | Titulares y reportes recientes para una acción específica. |
| `GET` / `PUT` | `/api/profile` | Lee o actualiza preferencias, secciones, feeds y palabras silenciadas. |
| `GET` / `POST` | `/api/profile/opml` | Descarga respaldo OPML 2.0 o importa feeds nuevos desde un archivo OPML. |
| `POST` | `/api/profile/topic` | Agrega un tema seguido vía Google News Chile. |
| `POST` | `/api/profile/youtube` | Resuelve y agrega un canal de YouTube por `@handle` o URL. |
| `POST` | `/api/profile/feedback` | Ajusta peso de interés (`boost`) o silencia (`mute`) una palabra clave. |
| `GET` / `POST` | `/api/saved` | Lista o guarda noticias para leer después. |
| `POST` | `/api/saved/highlight` | Añade una frase subrayada a las notas de un artículo guardado. |
| `PATCH` / `DELETE` | `/api/saved/:id` | Edita notas/estado o elimina una noticia guardada. |
| `GET` | `/api/saved/export` | Exporta noticias guardadas a Markdown (`noticias_guardadas.md`). |
| `GET` | `/api/network-info` | Devuelve URL local, IP Wi-Fi, clave de acceso y código QR SVG para abrir en el celular. |
| `GET` | `/api/antigravity-prompt` | Genera el prompt listo para curar una nueva edición en Antigravity. |

---

## Instalación y arranque rápido

Requisito: **Node.js `>= 22.5`** (por el módulo nativo `node:sqlite`).

```bash
npm install
npm run build
npm run collect
npm run start
```

Una vez iniciado, abre `http://127.0.0.1:4173` en tu computador (o escanea el QR dentro de la app para abrirlo desde tu celular en la misma red Wi-Fi).

Otros comandos útiles:

```bash
npm run export-pending                         # Exporta candidatos equilibrados por sección
npm run import-edition -- data/pending_curated.json
npm test                                       # 26 pruebas unitarias
```

El archivo `data/profile.json` y la base `data/radar.db` se crean automáticamente en el primer arranque y están ignorados en `.gitignore`.

---

## Estado actual y preguntas abiertas para feedback

**Estado actual:**
- **Fase 1 + Wave 4 (operativas):** 6 secciones en español, curación con *6 claves de hoy*, clustering por evento, búsqueda global `⌘K`, subrayado de frases en Modo Artículo Limpio, canales de YouTube, Bolsa NY + IPSA Santiago (estado de mercado, pulso Watchlist, rango 52 semanas), OPML y PWA móvil con soporte offline de la última edición.
- **Fase 2 (pausada):** Resumen en audio / mini-podcast diario a 2 voces chilenas.

**Si estás revisando este repositorio (humano u otra IA), nos sirve muchísimo tu opinión sobre:**
1. **Resiliencia y seguridad en red local:** ¿Queda algún borde en `server/reader.ts` (por ejemplo *DNS rebinding* entre `dns.lookup` y `fetch`, o manejo de tamaño máximo de respuesta) o en `server/markets.ts` (`SPIPSA.SN` está congelado en Yahoo Finance desde el 31-08-2026: ¿qué fuente gratuita del IPSA conviene usar?)?
2. **Búsqueda en español sin acentos:** Hoy `searchAll` usa `LIKE` en SQLite nativo (`lower()` solo pliega ASCII). ¿Conviene añadir una columna normalizada sin tildes o FTS5 con tokenizer `unicode61 remove_diacritics 2`?
3. **Bolsa y reportes de ganancias (*earnings*):** ¿Cuál sería la forma más liviana y gratuita de sumar un **calendario de próximos reportes** y un resumen **"A favor vs. Riesgos"** por acción?
4. **Clustering por evento:** Hoy agrupamos dentro de la misma sección y 48 h con Jaccard `>= 0.45` o solapamiento `>= 0.62`. ¿Cómo evitarías falsos positivos en noticias financieras repetitivas tipo *"acciones suben por inflación"*?
5. **Siguiente salto UX móvil:** ¿Qué mejorarías primero para lectura diaria desde el celular (subrayado táctil, compartir enlaces hacia Guardadas, alertas puntuales por Telegram)?
