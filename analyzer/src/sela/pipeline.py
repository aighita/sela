"""SELA's file analysis and artifact-writing pipeline."""

import hashlib
import json
import logging
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory

import librosa
import numpy as np

from . import ANALYSIS_VERSION, WORKER_VERSION
from .config import AnalyzerConfig
from .embeddings import EmbeddingProvider, embedding
from .melody import extract as extract_melody
from .features import rhythm, spectral, tonal, waveform
from .media import AnalysisError, decode, inspect, loudness, run
from .models import AnalysisResult, Artifacts, DynamicsAnalysis, Fingerprint, Processing, Quality

logger = logging.getLogger(__name__)


def timestamp() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def artifact_path(asset_id: str, version: str = ANALYSIS_VERSION) -> Path:
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", asset_id):
        raise AnalysisError("asset_id must contain 1–128 letters, digits, underscores or hyphens")
    return Path("audio")/asset_id/"analysis"/version/"waveform-v1.json"


def write_json(path: Path, payload: dict) -> None:
    """Atomic replacement makes successful retries reuse the same artifact path."""
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent,
                                prefix=f".{path.name}.", suffix=".tmp", delete=False) as handle:
            temp_path = Path(handle.name)
            json.dump(payload, handle, indent=2, allow_nan=False)
            handle.write("\n")
        temp_path.replace(path)
    finally:
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)


def analyze_file(audio_path: str | Path, *, output: str | Path | None = None,
                 artifact_root: str | Path | None = None, asset_id: str | None = None,
                 config: AnalyzerConfig | None = None,
                 embedding_provider: EmbeddingProvider | None = None,
                 fingerprint: bool = False) -> AnalysisResult:
    config = config or AnalyzerConfig()
    path = Path(audio_path).resolve()
    started_at, start = timestamp(), time.perf_counter()
    source = inspect(path, config)
    if asset_id is None:
        with path.open("rb") as handle:
            asset_id = hashlib.file_digest(handle, "sha256").hexdigest()
    relative_artifact = artifact_path(asset_id)
    output = Path(output) if output is not None else Path("analyzer/output")/asset_id/ANALYSIS_VERSION/"analysis.json"
    root = Path(artifact_root) if artifact_root is not None else output.parent
    waveform_path = root/relative_artifact
    # Never overwrite the original input, even if a caller chooses conflicting paths.
    if path in (output.resolve(), waveform_path.resolve()) or output.resolve() == waveform_path.resolve():
        raise AnalysisError("Output, waveform and source paths must be distinct")
    warnings, modules = [], {}

    def measure(name, fn):
        tick = time.perf_counter()
        try:
            return fn()
        finally:
            modules[name] = time.perf_counter()-tick

    with TemporaryDirectory(prefix="analyzer-") as temp:
        decoded_path = Path(temp)/"mir.wav"
        y, peak, source_rms, decoding_warning = measure("decode", lambda: decode(path, decoded_path, source, config))
        duration = len(y)/config.sample_rate
        if decoding_warning or abs(duration-source.duration_seconds) > 0.15:
            warnings.append("DECODING_WARNING")
        if duration < config.min_duration_seconds:
            warnings.append("AUDIO_TOO_SHORT")
        if source.channels > 2:
            warnings.append("UNSUPPORTED_CHANNEL_LAYOUT")
        if peak >= 0.999:
            warnings.append("AUDIO_CLIPPED")
        if source_rms < config.near_silent_rms:
            warnings.append("AUDIO_NEAR_SILENT")

        rhythm_result, rhythm_warnings = measure("rhythm", lambda: rhythm(y, config))
        tonal_result, tonal_warnings = measure("tonal", lambda: tonal(y, config))
        warnings.extend(rhythm_warnings + tonal_warnings)
        spectral_result = measure("spectral", lambda: spectral(y, config.sample_rate))
        frame_rms = librosa.feature.rms(y=y)
        if duration < 0.4 or source_rms < config.near_silent_rms:
            lufs, lra = None, None
        else:
            lufs, lra = measure("loudness", lambda: loudness(decoded_path, config))
        dynamics = DynamicsAnalysis(integrated_lufs=lufs, loudness_range=lra,
                                    rms_mean=float(np.mean(frame_rms)), rms_peak=float(np.max(frame_rms)),
                                    crest_factor=peak/source_rms if source_rms > 0 else None)
        vector, fp = None, None
        if embedding_provider is not None:
            try:
                # Model gets the decoded, original-channel file and owns resampling.
                vector = measure("embedding", lambda: embedding(embedding_provider, decoded_path))
            except Exception:
                logger.exception("Embedding failed for %s", asset_id)
                warnings.append("EMBEDDING_FAILED")
        if fingerprint:
            try:
                def fingerprint_audio():
                    version = run([config.fpcalc, "-version"], config)
                    data = json.loads(run([config.fpcalc, "-json", "-length", "0", str(decoded_path)], config).stdout)
                    if not data.get("fingerprint"):
                        raise AnalysisError("Chromaprint produced an empty fingerprint")
                    return Fingerprint(version=(version.stdout or version.stderr).strip(), value=data["fingerprint"])
                fp = measure("fingerprint", fingerprint_audio)
            except Exception:
                logger.exception("Fingerprint failed for %s", asset_id)
                warnings.append("FINGERPRINT_FAILED")
        peaks = measure("waveform", lambda: waveform(y, config.waveform_points))
        melody = measure("melody", lambda: extract_melody(y, config.sample_rate))
        measure("artifacts", lambda: write_json(waveform_path, peaks.model_dump(by_alias=True)))

    result = AnalysisResult(
        analysis_version=ANALYSIS_VERSION, asset_id=asset_id, source=source,
        rhythm=rhythm_result, tonal=tonal_result, dynamics=dynamics, spectral=spectral_result,
        embedding=vector, melody=melody.model_dump(by_alias=True), fingerprint=fp, artifacts=Artifacts(waveform=relative_artifact.as_posix()),
        quality=Quality(warnings=list(dict.fromkeys(warnings)),
                        overall_confidence=(rhythm_result.confidence+tonal_result.confidence)/2),
        processing=Processing(started_at=started_at, completed_at=timestamp(), worker_version=WORKER_VERSION,
                              processing_seconds=time.perf_counter()-start, modules=modules))
    write_json(output, result.model_dump(by_alias=True))
    logger.info(json.dumps({"assetId": asset_id, "analysisVersion": ANALYSIS_VERSION,
                           "durationSeconds": duration, "processingSeconds": result.processing.processing_seconds,
                           "modules": modules, "status": "ready"}))
    return result
