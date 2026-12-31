#!/usr/bin/env python3
"""Descarga una voz neuronal en español de Piper para uso 100% offline."""

from __future__ import annotations

import os
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VOICES_DIR = ROOT / "data" / "voices"

VOICES = {
    "es_MX-ald-medium": {
        "onnx": "https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_MX/ald/medium/es_MX-ald-medium.onnx",
        "json": "https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_MX/ald/medium/es_MX-ald-medium.onnx.json",
    },
    "es_ES-davefx-medium": {
        "onnx": "https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_ES/davefx/medium/es_ES-davefx-medium.onnx",
        "json": "https://huggingface.co/rhasspy/piper-voices/resolve/main/es/es_ES/davefx/medium/es_ES-davefx-medium.onnx.json",
    },
}


def download(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 1000:
        print(f"Ya existe: {dest.name} ({dest.stat().st_size / 1_048_576:.1f} MB)")
        return
    print(f"Descargando {dest.name}...")
    tmp = dest.with_suffix(dest.suffix + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": "RadarEditorial/1.0"})
    with urllib.request.urlopen(req, timeout=120) as resp, open(tmp, "wb") as out:
        while True:
            chunk = resp.read(1024 * 256)
            if not chunk:
                break
            out.write(chunk)
    os.replace(tmp, dest)
    print(f"Listo: {dest.name} ({dest.stat().st_size / 1_048_576:.1f} MB)")


def main() -> int:
    VOICES_DIR.mkdir(parents=True, exist_ok=True)
    targets = sys.argv[1:] or ["es_MX-ald-medium"]
    ok = 0
    for name in targets:
        meta = VOICES.get(name)
        if not meta:
            print(f"Voz desconocida: {name}. Opciones: {', '.join(VOICES)}", file=sys.stderr)
            continue
        try:
            download(meta["onnx"], VOICES_DIR / f"{name}.onnx")
            download(meta["json"], VOICES_DIR / f"{name}.onnx.json")
            ok += 1
        except Exception as exc:
            print(f"No se pudo descargar {name}: {exc}", file=sys.stderr)
    return 0 if ok > 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
