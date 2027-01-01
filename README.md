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

## Qué hace

- **Portada de diario:** una noticia principal, bloques por sección, barra de secciones siempre a mano y avance de lectura (*"Llevas 5 de 19"*). Si la edición no es la de hoy, lo avisa y ofrece traer la nueva.
- **Lector limpio:** el texto completo se abre dentro de la app, con noticia anterior y siguiente (botones o flechas del teclado), tamaño y tipo de letra a elección, y frases que se guardan al seleccionarlas. Si un medio no deja leer el texto, lo dice y ofrece reintentar o abrir el original; un corte de internet se informa aparte.
- **Lista de lectura:** noticias *Por leer*, *Favoritas* y *Archivadas*, con buscador y notas que se guardan solas. Una noticia con notas no se borra al tocar el marcador de la portada.
- **Búsqueda global (`⌘K` o `/`):** busca en todas las ediciones, guardadas y notas, sin importar tildes ni el orden de las palabras (índice FTS5 de SQLite).
- **Bolsa:** tabla de índices, Nueva York y Santiago ordenable por alza o baja, y ficha por valor con gráfico de 1 semana, 1 mes, 6 meses y 1 año. Calendario propio de feriados y cierres anticipados. Si Yahoo Finance falla, se muestra el último precio con su hora.
- **Agrupación por evento:** junta la misma noticia de distintos medios (misma sección, 48 horas). Es prudente a propósito: no une titulares con empresas, cifras o sentidos distintos, así que puede dejar separadas algunas que sí iban juntas.
- **Personalizar:** los cambios se guardan solos, con opción de deshacer al quitar una fuente. Incluye temas, canales de YouTube, noticias por sección, fotos y respaldo **OPML 2.0**.
- **Sin conexión:** la app instalada abre la última edición, las guardadas y los artículos ya leídos aunque el servidor esté apagado. Necesita `localhost` o HTTPS: por Wi-Fi (`http://192.168…`) el navegador del celular no lo permite.
- **Descargas seguras:** artículos, fuentes y canales pasan por `server/safe-fetch.ts`, que revisa la dirección IP en la misma conexión, sigue hasta 5 redirecciones y corta a los 3 MB. Por eso no acepta fuentes alojadas en la red de tu casa. Las páginas se procesan en un hilo aparte con 6 segundos de límite.
- **Acceso protegido en la red local:** tu computador entra directo; cualquier otro aparato necesita la clave incluida en el QR (se guarda en `data/access-key.txt`; para cambiarla, borra ese archivo y reinicia). La app solo responde a sus propias direcciones y rechaza cambios iniciados desde otros sitios web. Si la abres con otro nombre (por ejemplo, un dominio de Tailscale), agrégalo en `RADAR_HOSTS`, separado por comas.

---

## Arquitectura y flujo de datos

```mermaid
flowchart LR
  A["Fuentes RSS + YouTube + Google News"] --> B["Colectores y Clustering (server/collectors, clustering.ts, scoring.ts)"]
  M["Yahoo Finance + Estado Bolsas (server/markets.ts)"] --> E["API Express (server/index.ts)"]
  B --> C["SQLite WAL nativo (node:sqlite)"]
  C <--> D["Curación vía Skill Antigravity (.agents/skills)"]
  C --> E
  E --> F["Frontend React 19 + Vite 6 + Tailwind v4 + PWA"]
  F --> G["Navegador local y Celular en Wi-Fi (QR)"]
```

**Stack principal:**
- **Runtime / Backend:** Node.js `>= 22.5` (ESM), `node:sqlite` (`DatabaseSync` en modo WAL), Express 4, TypeScript, `cheerio`, `fast-xml-parser`, `@mozilla/readability`, `linkedom` y `qrcode`.
- **Frontend:** React 19, Vite 6, Tailwind CSS v4, `lucide-react` y PWA (`manifest.webmanifest`, íconos PNG y SVG, `sw.js`).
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
│   ├── clustering.ts                # Decide si dos titulares cuentan el mismo hecho
│   ├── cli.ts                       # Comandos collect, export-pending e import-edition
│   ├── db.ts                        # SQLite (ediciones, guardadas, artículos y búsqueda FTS5)
│   ├── index.ts                     # Servidor Express (0.0.0.0:4173) y API REST
│   ├── markets.ts                   # Cotizaciones, historial, horarios de bolsas y noticias
│   ├── opml.ts                      # Exportación e importación OPML 2.0 por sección
│   ├── paths.ts                     # Rutas del proyecto y archivos en data/
│   ├── profile.ts                   # Perfil por defecto, feeds y watchlist (18 símbolos)
│   ├── reader.ts                    # Modo Artículo Limpio (Readability y sanitización)
│   ├── reader-worker.ts             # Hilo aparte donde se procesan las páginas
│   ├── safe-fetch.ts                # Descargas que no pueden llegar a tu red local
│   ├── scoring.ts                   # Canonicalización, agrupación y puntaje por reglas
│   └── youtube.ts                   # Resolución de canales YouTube (@handle o URL)
├── shared/
│   ├── text.ts                      # Comparar texto sin tildes ni mayúsculas
│   └── types.ts                     # Tipos compartidos entre servidor y frontend
├── tests/
│   └── core.test.ts                 # Pruebas unitarias (69 tests)
├── tts/                             # Base pausada para Fase 2 (scripts Python de Piper TTS)
└── web/
    ├── public/                      # PWA (manifest, ícono SVG, service worker)
    └── src/
        ├── components/              # FrontPage, ReaderDrawer, SavedList, BolsaDashboard, GlobalSearchModal, etc.
        ├── lib/                     # Portada, precios, notas, búsqueda y preferencias de lectura
        ├── api.ts                   # Cliente HTTP hacia la API local
        └── App.tsx                  # Navegación principal y estado de la app
```

> **Nota sobre `tts/`:** Contiene scripts de una prueba inicial de voz offline (*Piper TTS*). La **Fase 2 de Audio** está pausada para reemplazar esa voz por una opción más natural (ej. voces neurales en español chileno o guion conversacional a 2 voces).

---

## Endpoints principales de la API

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/editions` | Lista ediciones guardadas (cacheada *network-first* por `sw.js`). |
| `GET` | `/api/editions/:id` | Detalle de una edición con todas sus noticias y claves. |
| `POST` | `/api/collect` | Recolecta fuentes RSS/YouTube y crea una edición sin curar. |
| `GET` | `/api/markets/:symbol/history` | Historial para el gráfico (`?range=1w`, `1m`, `6m` o `1y`). |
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
npm run export-static                          # Exporta ediciones + artículos limpios para Vercel
npm test                                       # 69 pruebas unitarias
```

El archivo `data/profile.json` y la base `data/radar.db` se crean automáticamente en el primer arranque y están ignorados en `.gitignore`.

---

## Desplegar gratis en Vercel ($0/mes)

El repositorio soporta **modo nube estático + funciones serverless** sin romper la app local de tu Mac:

- Las noticias y los artículos limpios pre-extraídos se publican en `web/public/published/` mediante `npm run export-static` (cada vez que quieras subir la edición del día, se corre ese comando y se hace `git push origin main`).
- La **Bolsa en vivo** (cotizaciones, gráficos `1w/1m/6m/1y`, validación de tickers, noticias por acción y lector limpio bajo demanda) corre en funciones TypeScript ESM dentro de `api/`.
- Las notas, guardadas, preferencias y noticias leídas se guardan en el navegador de cada dispositivo (`localStorage`), con **HTTPS automático** y caché offline real en iPhone (`sw.js` `v5`).

Para activarlo: importa `Pacortes2021/radar-editorial` en [vercel.com/new](https://vercel.com/new) y pulsa **Deploy**. `vercel.json` ya configura `buildCommand` (`npm run build:vercel`), `outputDirectory` (`dist/web`), rutas y encabezados de caché.

---

## Estado actual y preguntas abiertas para feedback

**Estado actual:**
- **Operativo:** todo lo descrito en *Qué hace*.
- **Fase 2 (pausada):** resumen en audio / mini-podcast diario a 2 voces chilenas.
- **IPSA:** desde septiembre de 2026 el índice lo administra MSCI y Yahoo Finance dejó de actualizar `SPIPSA.SN`. La app conserva ese símbolo en tu lista, pero pide los datos de `MXIPSAGC.SN`.

**Si estás revisando este repositorio (humano u otra IA), nos sirve muchísimo tu opinión sobre:**
1. **Reportes de ganancias:** ¿cuál sería la forma más liviana y gratuita de sumar un calendario de próximos reportes?
2. **Agrupación por evento:** ¿qué titulares de un mismo hecho quedan separados y deberían unirse? (`server/clustering.ts`)
3. **Celular sin conexión:** ¿cuál es la manera más simple de tener HTTPS en la red de la casa para que la app instalada funcione sin señal?
