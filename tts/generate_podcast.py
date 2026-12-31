#!/usr/bin/env python3
"""Genera un mini-podcast MP3 en español con capítulos y cortinilla suave, 100% offline."""

from __future__ import annotations

import json
import math
import re
import struct
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

SAMPLE_RATE = 22050


def clean_speech_text(text: str) -> str:
    text = re.sub(r"```[\s\S]*?```", " ", text)
    text = re.sub(r"`([^`]+)`", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"https?://\S+", "", text)
    text = re.sub(r"^#{1,6}\s*", "", text, flags=re.MULTILINE)
    text = re.sub(r"[*_~>#]", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def find_piper_model(voices_dir: Path, pattern: str) -> Path | None:
    if not voices_dir.exists():
        return None
    for candidate in sorted(voices_dir.glob("*.onnx")):
        if pattern in candidate.name.lower():
            return candidate
    return None


def make_chime_pcm(duration_sec: float = 0.36, volume: float = 0.16) -> bytes:
    """Cortinilla suave (acorde cálido breve) generada en Python puro."""
    total_frames = int(SAMPLE_RATE * duration_sec)
    buf = bytearray()
    for i in range(total_frames):
        t = i / SAMPLE_RATE
        attack = min(1.0, t / 0.018)
        decay = math.exp(-t * 9.5)
        env = attack * decay
        sample = (
            0.60 * math.sin(2.0 * math.pi * 440.0 * t)
            + 0.35 * math.sin(2.0 * math.pi * 659.25 * t)
            + 0.15 * math.sin(2.0 * math.pi * 880.0 * max(0.0, t - 0.05))
        ) * env * volume
        val = max(-32767, min(32767, int(sample * 32767)))
        buf.extend(struct.pack("<h", val))
    return bytes(buf)


def make_silence_pcm(duration_sec: float) -> bytes:
    frames = int(SAMPLE_RATE * duration_sec)
    return b"\x00\x00" * frames


def normalize_to_wav(src: Path, dest: Path, ffmpeg_bin: str, speed: float = 1.0) -> None:
    """Convierte cualquier audio a WAV mono 22050Hz PCM16 aplicando velocidad con atempo si corresponde."""
    cmd = [ffmpeg_bin, "-y", "-loglevel", "error", "-i", str(src)]
    filters: list[str] = []
    if abs(speed - 1.0) > 0.02:
        clamped = max(0.5, min(2.0, speed))
        filters.append(f"atempo={clamped:.3f}")
    if filters:
        cmd.extend(["-filter:a", ",".join(filters)])
    cmd.extend(["-ac", "1", "-ar", str(SAMPLE_RATE), "-c:a", "pcm_s16le", str(dest)])
    subprocess.run(cmd, check=True)


def synth_with_piper(text: str, model_path: Path, out_wav: Path, length_scale: float) -> None:
    from piper_tts import PiperVoice, SynthesisConfig  # type: ignore

    voice = PiperVoice.load(str(model_path))
    syn_cfg = SynthesisConfig(length_scale=length_scale)
    with wave.open(str(out_wav), "wb") as wav_file:
        voice.synthesize_wav(text, wav_file, syn_config=syn_cfg)


def synth_with_piper_fallback_cli(text: str, model_path: Path, out_wav: Path, length_scale: float) -> None:
    piper_bin = Path(sys.executable).parent / "piper"
    cmd = [
        str(piper_bin if piper_bin.exists() else "piper"),
        "--model",
        str(model_path),
        "--length_scale",
        f"{length_scale:.2f}",
        "--output_file",
        str(out_wav),
    ]
    subprocess.run(cmd, input=text.encode("utf-8"), check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def synth_with_macos_say(text: str, voice_name: str, out_aiff: Path, speed: float) -> None:
    rate = max(130, min(260, round(180 * speed)))
    cmd = ["/usr/bin/say", "-v", voice_name, "-r", str(rate), "-o", str(out_aiff), text]
    subprocess.run(cmd, check=True)


def resolve_engine(requested: str, voices_dir: Path) -> tuple[str, str, Path | None]:
    mx_model = find_piper_model(voices_dir, "es_mx")
    es_model = find_piper_model(voices_dir, "es_es")

    if requested == "piper-es-mx" and mx_model:
        return ("piper", mx_model.stem, mx_model)
    if requested == "piper-es-es" and es_model:
        return ("piper", es_model.stem, es_model)
    if requested == "macos-monica":
        return ("macos", "Mónica", None)
    if requested == "macos-paulina":
        return ("macos", "Paulina", None)

    # auto-neural: prefer local Piper neural Spanish model, fall back to macOS Paulina
    if mx_model:
        return ("piper", mx_model.stem, mx_model)
    if es_model:
        return ("piper", es_model.stem, es_model)
    return ("macos", "Paulina", None)


def synthesize_chapter(
    text: str,
    engine: str,
    voice_label: str,
    model_path: Path | None,
    speed: float,
    ffmpeg_bin: str,
    tmp_dir: Path,
    idx: int,
) -> tuple[Path, str, str]:
    raw_file = tmp_dir / f"ch_{idx}_raw.wav"
    norm_file = tmp_dir / f"ch_{idx}_norm.wav"
    length_scale = max(0.65, min(1.4, 1.0 / max(0.6, speed)))

    if engine == "piper" and model_path is not None:
        try:
            synth_with_piper(text, model_path, raw_file, length_scale)
            normalize_to_wav(raw_file, norm_file, ffmpeg_bin, speed=1.0)
            return (norm_file, "piper", voice_label)
        except Exception as py_err:
            try:
                synth_with_piper_fallback_cli(text, model_path, raw_file, length_scale)
                normalize_to_wav(raw_file, norm_file, ffmpeg_bin, speed=1.0)
                return (norm_file, "piper", voice_label)
            except Exception as cli_err:
                print(
                    f"[tts] Piper falló ({py_err} / {cli_err}); usando Paulina (macOS).",
                    file=sys.stderr,
                )
                engine = "macos"
                voice_label = "Paulina"

    raw_aiff = tmp_dir / f"ch_{idx}_raw.aiff"
    synth_with_macos_say(text, voice_label, raw_aiff, speed=speed)
    normalize_to_wav(raw_aiff, norm_file, ffmpeg_bin, speed=1.0)
    return (norm_file, "macos", voice_label)


def main() -> int:
    payload = json.loads(sys.stdin.read())
    output_path = Path(payload["outputPath"])
    voices_dir = Path(payload["voicesDir"])
    ffmpeg_bin = str(payload.get("ffmpegBin") or "ffmpeg")
    requested_voice = str(payload.get("voice") or "auto-neural")
    speed = float(payload.get("speed") or 1.05)
    chapters_in = list(payload.get("chapters") or [])

    if not chapters_in:
        raise SystemExit("No hay capítulos para sintetizar.")

    engine, voice_label, model_path = resolve_engine(requested_voice, voices_dir)
    actual_engine = engine
    actual_voice = voice_label

    output_path.parent.mkdir(parents=True, exist_ok=True)
    chime_pcm = make_chime_pcm()
    lead_silence = make_silence_pcm(0.28)
    gap_silence = make_silence_pcm(0.32)
    tail_silence = make_silence_pcm(0.50)

    chapters_out: list[dict] = []
    current_frames = 0

    with tempfile.TemporaryDirectory(prefix="radar_tts_") as tmp_str:
        tmp_dir = Path(tmp_str)
        combined_wav = tmp_dir / "combined.wav"

        with wave.open(str(combined_wav), "wb") as out_wav:
            out_wav.setnchannels(1)
            out_wav.setsampwidth(2)
            out_wav.setframerate(SAMPLE_RATE)

            out_wav.writeframes(lead_silence)
            current_frames += len(lead_silence) // 2

            for idx, ch in enumerate(chapters_in):
                text = clean_speech_text(str(ch.get("text") or ""))
                if not text:
                    continue

                if idx > 0:
                    out_wav.writeframes(gap_silence)
                    current_frames += len(gap_silence) // 2
                    out_wav.writeframes(chime_pcm)
                    current_frames += len(chime_pcm) // 2
                    out_wav.writeframes(gap_silence)
                    current_frames += len(gap_silence) // 2

                start_sec = current_frames / SAMPLE_RATE
                chapter_wav, used_engine, used_voice = synthesize_chapter(
                    text, engine, voice_label, model_path, speed, ffmpeg_bin, tmp_dir, idx
                )
                actual_engine = used_engine
                actual_voice = used_voice
                engine = used_engine
                voice_label = used_voice

                with wave.open(str(chapter_wav), "rb") as cw:
                    pcm = cw.readframes(cw.getnframes())
                    out_wav.writeframes(pcm)
                    current_frames += len(pcm) // 2

                end_sec = current_frames / SAMPLE_RATE
                chapters_out.append(
                    {
                        "id": str(ch.get("id") or f"ch-{idx + 1}"),
                        "itemId": ch.get("itemId") or None,
                        "title": str(ch.get("title") or f"Capítulo {idx + 1}"),
                        "text": text,
                        "startSec": round(start_sec, 2),
                        "endSec": round(end_sec, 2),
                    }
                )

            out_wav.writeframes(tail_silence)
            current_frames += len(tail_silence) // 2

        duration_sec = current_frames / SAMPLE_RATE
        cmd = [
            ffmpeg_bin,
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(combined_wav),
            "-codec:a",
            "libmp3lame",
            "-b:a",
            "128k",
            "-ar",
            str(SAMPLE_RATE),
            str(output_path),
        ]
        subprocess.run(cmd, check=True)

    result = {
        "audioPath": str(output_path),
        "durationSec": round(duration_sec, 2),
        "engine": actual_engine,
        "voiceUsed": actual_voice,
        "chapters": chapters_out,
    }
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
