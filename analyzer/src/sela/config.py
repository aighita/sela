"""Configuration for the SELA analysis engine."""

from pydantic import BaseModel, ConfigDict, Field, model_validator


class AnalyzerConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")
    max_file_bytes: int = Field(default=250_000_000, gt=0)
    max_duration_seconds: float = Field(default=600, gt=0)
    min_duration_seconds: float = Field(default=1, ge=0)
    allowed_extensions: tuple[str, ...] = ("wav", "flac", "mp3", "aac", "m4a", "ogg", "opus")
    sample_rate: int = Field(default=44100, ge=8000)
    waveform_points: int = Field(default=256, ge=1, le=65536)
    max_channels: int = Field(default=8, ge=1, le=32)
    max_decoded_bytes: int = Field(default=512_000_000, gt=0)
    command_timeout_seconds: float = Field(default=180, gt=0)
    near_silent_rms: float = Field(default=0.0001, gt=0)
    min_bpm_confidence: float = Field(default=0.2, ge=0, le=1)
    min_key_confidence: float = Field(default=0.3, ge=0, le=1)
    map_bpm_min: float = Field(default=70, gt=0)
    map_bpm_max: float = Field(default=180, gt=0)
    ffmpeg: str = "ffmpeg"
    ffprobe: str = "ffprobe"
    fpcalc: str = "fpcalc"

    @model_validator(mode="after")
    def validate_ranges(self):
        if self.min_duration_seconds > self.max_duration_seconds:
            raise ValueError("minimum duration exceeds maximum")
        if self.map_bpm_max < 2 * self.map_bpm_min:
            raise ValueError("map BPM range must span at least an octave")
        return self
