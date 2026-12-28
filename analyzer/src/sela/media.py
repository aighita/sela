"""SELA input decoding via FFmpeg. All commands use argument arrays."""
import json
import math
import re
import subprocess
from pathlib import Path

import numpy as np
import soundfile as sf

from .config import AnalyzerConfig
from .models import Source


class AnalysisError(RuntimeError):
    pass


def run(args: list[str], config: AnalyzerConfig) -> subprocess.CompletedProcess:
    try:
        return subprocess.run(args, capture_output=True, text=True, check=True,
                              timeout=config.command_timeout_seconds)
    except FileNotFoundError as exc:
        raise AnalysisError(f"Required executable unavailable: {args[0]}") from exc
    except subprocess.TimeoutExpired as exc:
        raise AnalysisError(f"{args[0]} exceeded timeout") from exc
    except subprocess.CalledProcessError as exc:
        raise AnalysisError(f"{args[0]} failed: {exc.stderr[-2000:]}") from exc


def inspect(path: Path, config: AnalyzerConfig) -> Source:
    if not path.is_file():
        raise AnalysisError(f"Audio file does not exist: {path}")
    if path.stat().st_size > config.max_file_bytes:
        raise AnalysisError("Input exceeds max_file_bytes")
    if path.suffix.lower().lstrip(".") not in config.allowed_extensions:
        raise AnalysisError("Unsupported file extension")
    probe = run([config.ffprobe, "-v", "error", "-show_streams", "-show_format",
                 "-of", "json", str(path)], config)
    try:
        data = json.loads(probe.stdout)
        stream = next(s for s in data["streams"] if s["codec_type"] == "audio")
        fmt = data["format"]
        duration = float(stream.get("duration", fmt.get("duration", 0)))
        if not math.isfinite(duration) or duration <= 0:
            raise ValueError("invalid duration")
        if duration > config.max_duration_seconds:
            raise AnalysisError("Input exceeds max_duration_seconds")
        channels = int(stream["channels"])
        if channels > config.max_channels:
            raise AnalysisError("Input exceeds max_channels")
        if (duration + 0.1) * channels * config.sample_rate * 4 > config.max_decoded_bytes:
            raise AnalysisError("Decoded input exceeds max_decoded_bytes")
        bit_rate = stream.get("bit_rate", fmt.get("bit_rate"))
        return Source(duration_seconds=duration, container=fmt["format_name"],
                      codec=stream["codec_name"], sample_rate=int(stream["sample_rate"]),
                      channels=channels, bit_rate=int(bit_rate) if bit_rate else None)
    except (KeyError, ValueError, StopIteration) as exc:
        raise AnalysisError("FFprobe did not report valid audio metadata") from exc


def decode(path: Path, target: Path, source: Source, config: AnalyzerConfig):
    cap = min(config.max_duration_seconds + 0.1,
              config.max_decoded_bytes / (source.channels * config.sample_rate * 4))
    proc = run([config.ffmpeg, "-nostdin", "-hide_banner", "-v", "warning", "-y",
                "-i", str(path), "-map", "0:a:0", "-vn", "-t", str(cap),
                "-ar", str(config.sample_rate), "-c:a", "pcm_f32le", str(target)], config)
    with sf.SoundFile(target) as audio:
        duration = len(audio) / audio.samplerate
        if not len(audio) or duration > config.max_duration_seconds + 1/config.sample_rate:
            raise AnalysisError("Decoded audio is empty or exceeds duration limit")
        if duration >= cap - 1/config.sample_rate and cap < config.max_duration_seconds:
            raise AnalysisError("Decoded input exceeds max_decoded_bytes")
        mono = np.empty(len(audio), dtype=np.float32)
        peak, energy, count, offset = 0.0, 0.0, 0, 0
        for block in audio.blocks(blocksize=65536, dtype="float32", always_2d=True):
            if not np.isfinite(block).all():
                raise AnalysisError("Decoded audio contains non-finite samples")
            mono[offset:offset+len(block)] = block.mean(axis=1)
            peak = max(peak, float(np.abs(block).max()))
            energy += float(np.sum(block.astype(np.float64)**2))
            count += block.size
            offset += len(block)
    return mono, peak, math.sqrt(energy/count), bool(proc.stderr.strip())


def loudness(decoded_path: Path, config: AnalyzerConfig) -> tuple[float | None, float | None]:
    proc = run([config.ffmpeg, "-nostdin", "-hide_banner", "-i", str(decoded_path),
                "-af", "ebur128", "-f", "null", "-"], config)
    summary = proc.stderr.rsplit("Summary:", 1)[-1]
    integrated = re.search(r"I:\s+([-\d.]+) LUFS", summary)
    spread = re.search(r"LRA:\s+([-\d.]+) LU", summary)
    if not integrated or not spread:
        raise AnalysisError("FFmpeg did not emit an EBU R128 summary")
    value = float(integrated[1])
    return (value, float(spread[1])) if value > -70 else (None, None)
