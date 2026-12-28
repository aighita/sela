import os
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, HttpUrl, SecretStr, model_validator

from sela.config import AnalyzerConfig


class Settings(BaseModel):
    r2_endpoint_url: HttpUrl
    r2_bucket: str = Field(min_length=1)
    r2_access_key_id: SecretStr = Field(min_length=1)
    r2_secret_access_key: SecretStr = Field(min_length=1)
    worker_api_key: SecretStr | None = None
    max_concurrent_analyses: int = Field(default=1, ge=1, le=16)
    max_file_bytes: int = Field(default=250_000_000, gt=0)
    max_duration_seconds: float = Field(default=600, ge=1)
    r2_connect_timeout_seconds: float = Field(default=10, gt=0)
    r2_read_timeout_seconds: float = Field(default=60, gt=0)
    embedding_provider: Literal["none", "clap"] = "none"
    clap_checkpoint: Path | None = None
    analysis_callback_url: HttpUrl | None = None
    jobs_directory: Path = Path("/app/jobs")

    @model_validator(mode="after")
    def validate_callback(self):
        if self.analysis_callback_url and self.analysis_callback_url.scheme != "https":
            raise ValueError("ANALYSIS_CALLBACK_URL must use HTTPS")
        if self.analysis_callback_url and self.max_concurrent_analyses != 1:
            raise ValueError("Callback mode requires MAX_CONCURRENT_ANALYSES=1")
        return self

    @classmethod
    def from_env(cls):
        values = {name: os.environ[name.upper()] for name in cls.model_fields
                  if os.environ.get(name.upper())}
        return cls.model_validate(values)

    def analyzer_config(self) -> AnalyzerConfig:
        return AnalyzerConfig(max_file_bytes=self.max_file_bytes,
                              max_duration_seconds=self.max_duration_seconds)
