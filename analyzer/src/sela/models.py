"""Canonical SELA analysis models."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel


class Record(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True,
                              extra="forbid", allow_inf_nan=False)


class Source(Record):
    duration_seconds: float = Field(gt=0)
    container: str
    codec: str
    sample_rate: int = Field(gt=0)
    channels: int = Field(gt=0)
    bit_rate: int | None = Field(default=None, gt=0)


class BpmCandidate(Record):
    bpm: float = Field(gt=0)
    score: float = Field(ge=0, le=1)


class RhythmAnalysis(Record):
    bpm: float | None = Field(default=None, gt=0)
    map_bpm: float | None = Field(default=None, gt=0)
    confidence: float = Field(default=0, ge=0, le=1)
    beats: list[float] = Field(default_factory=list)
    candidates: list[BpmCandidate] = Field(default_factory=list)
    onset_count: int = Field(default=0, ge=0)
    onset_rate: float = Field(default=0, ge=0)


class TonalAnalysis(Record):
    key: str | None = None
    pitch_class: int | None = Field(default=None, ge=0, le=11)
    mode: Literal["major", "minor"] | None = None
    confidence: float = Field(default=0, ge=0, le=1)
    tuning_hz: float | None = Field(default=None, gt=0)
    is_tonal: bool = False
    chroma_mean: list[float] | None = Field(default=None, min_length=12, max_length=12)


class DynamicsAnalysis(Record):
    integrated_lufs: float | None = None
    loudness_range: float | None = Field(default=None, ge=0)
    rms_mean: float = Field(ge=0)
    rms_peak: float = Field(ge=0)
    crest_factor: float | None = Field(default=None, ge=0)


class SpectralAnalysis(Record):
    centroid_mean_hz: float = Field(ge=0)
    centroid_std_hz: float = Field(ge=0)
    bandwidth_mean_hz: float = Field(ge=0)
    rolloff_mean_hz: float = Field(ge=0)
    zero_crossing_rate_mean: float = Field(ge=0, le=1)


class EmbeddingAnalysis(Record):
    model: str = Field(min_length=1)
    model_version: str = Field(min_length=1)
    dimensions: int = Field(gt=0)
    normalized: bool = True
    pooling: str = "provider-default"
    vector: list[float]

    @model_validator(mode="after")
    def validate_vector(self):
        if len(self.vector) != self.dimensions:
            raise ValueError("embedding dimension mismatch")
        if self.normalized and abs(sum(x*x for x in self.vector) - 1) > 1e-4:
            raise ValueError("embedding must have unit L2 norm")
        return self


class Fingerprint(Record):
    algorithm: str = "chromaprint"
    version: str
    value: str


class Artifacts(Record):
    waveform: str
    spectrogram: str | None = None


class Quality(Record):
    warnings: list[str] = Field(default_factory=list)
    overall_confidence: float = Field(ge=0, le=1)


class Processing(Record):
    started_at: str
    completed_at: str
    worker_version: str
    processing_seconds: float = Field(ge=0)
    modules: dict[str, float]


class MelodyAnalysis(Record):
    version: Literal["pyin-query-harmonic-cqt-dtw-v1"] = "pyin-query-harmonic-cqt-dtw-v1"
    step_seconds: Literal[0.25] = 0.25
    frames: list[list[int]] = Field(max_length=2400)

    @model_validator(mode="after")
    def validate_frames(self):
        if any(len(row) != 12 or any(x < 0 or x > 255 for x in row) for row in self.frames):
            raise ValueError("Expected twelve quantized pitch classes per frame")
        return self


class AnalysisResult(Record):
    analysis_version: str
    asset_id: str
    source: Source
    rhythm: RhythmAnalysis
    tonal: TonalAnalysis
    dynamics: DynamicsAnalysis
    spectral: SpectralAnalysis
    embedding: EmbeddingAnalysis | None = None
    melody: MelodyAnalysis | None = None
    fingerprint: Fingerprint | None = None
    artifacts: Artifacts
    quality: Quality
    processing: Processing


class Waveform(Record):
    version: int = 1
    channels: int = 1
    points: int = Field(gt=0)
    peaks: list[float]

    @model_validator(mode="after")
    def validate_peaks(self):
        if len(self.peaks) != self.points or any(p < 0 for p in self.peaks):
            raise ValueError("waveform peaks must match points and be nonnegative")
        return self
