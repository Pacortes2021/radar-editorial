---
name: radar-editorial
description: Actualiza y cura en español simple el diario personal Radar Editorial con sus 6 secciones (incluyendo Bolsa y Mercados con reportes de ganancias de Wall Street y Bolsa de Santiago IPSA) y canales de YouTube usando Antigravity sin API keys ni Ollama.
---

# Skill: Radar Editorial (Diario Personal — 6 Secciones)

Usa este skill cuando el usuario pida actualizar, curar o generar una nueva edición de **Radar Editorial** desde la raíz de este proyecto (`radar-editorial`).

## Pasos

1. **Recolectar noticias, reportes de ganancias y videos recientes:**
   ```bash
   npm run collect
   ```
2. **Exportar candidatos equilibrados por sección:**
   ```bash
   npm run export-pending
   ```
   Lee `data/pending_items.json` (incluye los 8 mejores candidatos por cada una de las 6 secciones: `actualidad`, `bolsa`, `economia`, `tecnologia`, `ciencia`, `entretenimiento`).

3. **Curar la edición en español natural y sin jerga:**
   - Selecciona **18 a 20 ítems** equilibrados (al menos 3 por sección), traduciendo al español cualquier noticia o reporte de ganancias (*earnings*) en inglés (`Seeking Alpha`, `CNBC`, `Nasdaq`, `Yahoo Finance`).
   - Prioriza relevancia para **Chile / Latinoamérica**, **Bolsa de Santiago (IPSA)** y las acciones de la Watchlist del usuario.
   - Marca **exactamente 1 noticia** como `is_featured: true` (la Noticia de Portada).
   - Escribe **`briefing_bullets`**: **6 claves rápidas** (una por sección) para *"Las 6 claves de hoy en 30 segundos"*.
   - Para cada ítem curado: `title_es`, `summary_simple_es`, `why_it_matters_es`, `key_takeaway_es`, `tags` y `ai_score` (`0–10`).

4. **Guardar `data/pending_curated.json` e importar:**
   ```bash
   npm run import-edition -- data/pending_curated.json
   ```

5. **Publicar la edición en la nube (Vercel, $0/mes) — si está conectado a GitHub:**
   ```bash
   npm run export-static
   git add web/public/published
   git commit -m "Edición diaria: $(date +%Y-%m-%d)"
   git push origin main
   ```
   Esto actualiza `web/public/published/` (ediciones recientes + artículos limpios pre-extraídos, sin incluir `isRead`, notas ni `data/`) y dispara el auto-deploy en Vercel.

6. **Confirmar al usuario** que la edición está lista en su Mac (`http://127.0.0.1:4173`) y publicada en Vercel (si aplica el paso 5).
