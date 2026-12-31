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

## Bolsa en vivo y Watchlist

- **Barra de cotizaciones en portada:** S&P 500 (`^GSPC`), Nasdaq (`^IXIC`), IPSA Santiago (`SPIPSA.SN`), Dólar CLP (`CLP=X`) y Cobre (`HG=F`) con variación diaria y minigráficos de 5 días.
- **Watchlist interactiva (sección Bolsa):** 18 símbolos precargados (índices, Big Tech EE.UU. y acciones chilenas `.SN`), formulario para agregar cualquier ticker (detecta `.SN` automáticamente si no lo escribes) y panel de titulares / reportes de ganancias al hacer clic en cada acción.

---

## Arquitectura y flujo de datos

```mermaid
flowchart LR
  A["Fuentes RSS + YouTube + Google News"] --> B["Colectores y Scoring (server/collectors, scoring.ts)"]
  M["Yahoo Finance (server/markets.ts)"] --> E["API Express (server/index.ts)"]
  B --> C["SQLite WAL nativo (node:sqlite)"]
  C <--> D["Curación vía Skill Antigravity (.agents/skills)"]
  C --> E
  E --> F["Frontend React 19 + Vite 6 + Tailwind v4 + PWA"]
  F --> G["Navegador local y Celular en Wi-Fi (QR)"]
```

**Stack principal:**
- **Runtime / Backend:** Node.js `>= 22.5` (ESM), `node:sqlite` (`DatabaseSync` en modo WAL), Express 4, TypeScript, `cheerio`, `fast-xml-parser`, `@mozilla/readability`, `linkedom` y `qrcode`.
- **Frontend:** React 19, Vite 6, Tailwind CSS v4, `lucide-react` y PWA (`manifest.webmanifest`, `icon.svg`, `sw.js`).
- **Curación IA sin API keys:** Workflow por CLI (`collect` → `export-pending` → edición curada por el agente → `import-edition`).

---

## Mapa de carpetas

```text
radar-editorial/
├── .agents/skills/radar-editorial/  # Skill para curar ediciones desde Antigravity
├── data/                            # Datos locales en runtime (ignorado en git salvo .gitkeep)
├── server/
│   ├── collectors/                  # Colectores RSS, YouTube, Google News y Yahoo Watchlist
│   ├── cli.ts                       # Comandos collect, export-pending e import-edition
│   ├── db.ts                        # Esquema y consultas SQLite (editions, items, saved, cache)
│   ├── index.ts                     # Servidor Express (0.0.0.0:4173) y API REST
│   ├── markets.ts                   # Cotizaciones, sparklines 5d y noticias por ticker
│   ├── paths.ts                     # Rutas del proyecto y archivos en data/
│   ├── profile.ts                   # Perfil por defecto, feeds y watchlist (18 símbolos)
│   ├── reader.ts                    # Extractor Modo Artículo Limpio (Readability + sanitización)
│   ├── scoring.ts                   # Canonicalización, deduplicación y puntaje por reglas
│   └── youtube.ts                   # Resolución de canales YouTube (@handle o URL)
├── shared/
│   └── types.ts                     # Tipos compartidos entre servidor y frontend
├── tests/
│   └── core.test.ts                 # Pruebas unitarias (scoring, DB, utilidades)
├── tts/                             # Base pausada para Fase 2 (scripts Python de Piper TTS)
└── web/
    ├── public/                      # PWA (manifest, ícono SVG, service worker)
    └── src/
        ├── components/              # UI: MarketStrip, BolsaDashboard, ReaderDrawer, NewsCard, etc.
        ├── lib/sections.ts          # Metadatos visuales de las 6 secciones
        ├── api.ts                   # Cliente HTTP hacia la API local
        └── App.tsx                  # Navegación principal (escritorio y barra móvil)
```

> **Nota sobre `tts/`:** Contiene scripts de una prueba inicial de voz offline (*Piper TTS*). La **Fase 2 de Audio** está pausada para reemplazar esa voz por una opción mucho más natural (ej. voces neurales en español chileno o guion conversacional a 2 voces).

---

## Endpoints principales de la API

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/editions` | Lista ediciones guardadas. |
| `GET` | `/api/editions/:id` | Detalle de una edición con todas sus noticias y claves. |
| `POST` | `/api/collect` | Recolecta fuentes RSS/YouTube y crea una edición sin curar. |
| `PATCH` | `/api/items/:id/read` | Marca o desmarca una noticia como leída. |
| `GET` | `/api/items/:id/article` | Extrae y cachea el Modo Artículo Limpio (`?refresh=1` fuerza recarga). |
| `GET` | `/api/markets` | Cotizaciones y sparklines de 5 días para la Watchlist (`?refresh=1`). |
| `POST` | `/api/markets/watchlist` | Valida y agrega un símbolo (detecta `.SN` si corresponde). |
| `DELETE` | `/api/markets/watchlist/:symbol` | Quita un símbolo de la Watchlist. |
| `GET` | `/api/markets/ticker-news/:symbol` | Titulares y reportes recientes para una acción específica. |
| `GET` / `PUT` | `/api/profile` | Lee o actualiza preferencias, secciones, feeds y palabras silenciadas. |
| `POST` | `/api/profile/topic` | Agrega un tema seguido vía Google News Chile. |
| `POST` | `/api/profile/youtube` | Resuelve y agrega un canal de YouTube por `@handle` o URL. |
| `POST` | `/api/profile/feedback` | Ajusta peso de interés (`boost`) o silencia (`mute`) una palabra clave. |
| `GET` / `POST` | `/api/saved` | Lista o guarda noticias para leer después. |
| `PATCH` / `DELETE` | `/api/saved/:id` | Edita notas/estado o elimina una noticia guardada. |
| `GET` | `/api/saved/export` | Exporta noticias guardadas a Markdown (`noticias_guardadas.md`). |
| `GET` | `/api/network-info` | Devuelve URL local, IP Wi-Fi y código QR SVG para abrir en el celular. |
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
npm test                                       # Pruebas unitarias
```

El archivo `data/profile.json` y la base `data/radar.db` se crean automáticamente en el primer arranque y están ignorados en `.gitignore`.

---

## Estado actual y preguntas abiertas para feedback

**Estado actual:**
- **Fase 1 (operativa):** 6 secciones en español, curación con *6 claves de hoy*, Modo Artículo Limpio, canales de YouTube, Bolsa NY + IPSA Santiago con Watchlist interactiva y PWA móvil por Wi-Fi.
- **Fase 2 (pausada):** Resumen en audio / mini-podcast diario con voces más naturales.

**Si estás revisando este repositorio (humano u otra IA), nos sirve muchísimo tu opinión sobre:**
1. **Arquitectura y resiliencia:** ¿Cómo mejorarías el manejo de caché, reintentos y límites de Yahoo Finance / RSS en `server/markets.ts` y `server/collectors/` sin añadir dependencias pesadas?
2. **Agrupación de noticias (*clustering*):** Hoy deduplicamos por URL canónica; ¿qué estrategia simple y local recomendarías para agrupar 3–5 notas de distintos medios sobre el mismo evento en una sola tarjeta?
3. **Bolsa y reportes de ganancias (*earnings*):** ¿Qué datos gratuitos o ligeros (ej. calendario de próximos reportes, estado abierto/cerrado de NY y Santiago, comparativa "a favor vs. riesgos") darían mayor valor sin convertir el diario en una terminal financiera abrumadora?
4. **Experiencia móvil y lectura:** ¿Qué mejoras de UX harían más agradable leer la edición desde el celular (búsqueda global, subrayados guardables en el Modo Artículo Limpio, modo offline real en el service worker)?
5. **Seguridad y limpieza:** ¿Ves algún riesgo en `server/reader.ts` o en los endpoints locales al exponer la app en la red Wi-Fi doméstica?
