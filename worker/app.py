import logging
import secrets
import shutil
import hashlib
import json
from contextlib import asynccontextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import BoundedSemaphore
from urllib.parse import urlparse
from urllib.request import Request, urlopen

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from sela import ANALYSIS_VERSION, WORKER_VERSION
from sela.media import AnalysisError, inspect, decode
from sela.melody import Melody, VERSION as MELODY_VERSION, extract as extract_melody, match as match_melody, warmup as warmup_melody
from sela.models import AnalysisResult, Waveform
from sela.pipeline import analyze_file
from sela.embeddings import ClapProvider

from .config import Settings
from .storage import R2Storage, WorkerError
from .jobs import DurableJobs, JobConflict, JobRequest

logger = logging.getLogger(__name__)


class AnalyzeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    object_key: str = Field(alias="objectKey", min_length=1, max_length=1024)
    asset_id: str | None = Field(default=None, alias="assetId", pattern=r"^[A-Za-z0-9_-]{1,128}$")
    filename: str | None = Field(default=None, min_length=1, max_length=255,
                                  description="Audio filename when objectKey has no supported extension")


class AnalyzeResponse(BaseModel):
    analysis: AnalysisResult
    waveform: Waveform


class MelodyRequest(AnalyzeRequest):
    query: bool = False


class MelodyCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1, max_length=128)
    melody: Melody


class MelodyMatchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: Melody
    candidates: list[MelodyCandidate] = Field(max_length=25)


def create_app(settings: Settings | None = None, storage=None, analyze=analyze_file) -> FastAPI:
    def process_job(app, payload: JobRequest):
        config = app.state.settings
        app.state.slots.acquire()
        try:
            with TemporaryDirectory(prefix="audio-job-") as directory:
                root = Path(directory)
                source = root / ("source" + Path(payload.filename).suffix.lower())
                app.state.storage.download(payload.object_key, source)
                with source.open("rb") as stream:
                    if hashlib.file_digest(stream, "sha256").hexdigest() != payload.source_hash:
                        raise WorkerError(422, "CHECKSUM_MISMATCH", "Downloaded audio checksum differs from upload")
                result = analyze(source, output=root / "analysis.json", artifact_root=root, asset_id=payload.asset_id,
                                 config=config.analyzer_config(), embedding_provider=app.state.embedding_provider)
                if result.embedding is None:
                    raise WorkerError(503, "EMBEDDING_FAILED", "Worker did not generate an embedding")
                waveform = Waveform.model_validate_json((root / result.artifacts.waveform).read_text())
                waveform_bytes = json.dumps(waveform.model_dump(by_alias=True), separators=(",", ":"), allow_nan=False).encode()
                request = Request(str(payload.waveform_url), data=waveform_bytes, method="PUT", headers={"Content-Type": "application/json"})
                with urlopen(request, timeout=60) as response:
                    if response.status not in (200, 201, 204):
                        raise RuntimeError("Waveform upload failed")
                canonical = result.model_dump(by_alias=True)
                canonical.pop("assetId")
                canonical["artifacts"]["waveform"] = payload.object_key + ".waveform.json"
                return {"status": "ready", "analysis": canonical, "waveform": waveform.peaks,
                        "waveformHash": hashlib.sha256(waveform_bytes).hexdigest()}
        except WorkerError as exc:
            return {"status": "failed", "code": exc.code, "error": str(exc)}
        except AnalysisError:
            logger.exception("Callback audio rejected")
            return {"status": "failed", "code": "INVALID_AUDIO", "error": "Audio could not be decoded or exceeds analysis limits"}
        finally:
            app.state.slots.release()

    @asynccontextmanager
    async def lifespan(app):
        config = settings or Settings.from_env()
        for command in ("ffmpeg", "ffprobe"):
            if not shutil.which(command):
                raise RuntimeError(f"Required executable missing: {command}")
        app.state.settings = config
        app.state.storage = storage if storage is not None else R2Storage(config)
        app.state.slots = BoundedSemaphore(config.max_concurrent_analyses)
        app.state.embedding_provider = None
        app.state.jobs = None
        try:
            if config.embedding_provider == "clap":
                if config.clap_checkpoint is None:
                    raise RuntimeError("CLAP_CHECKPOINT must point to a trusted HTSAT-tiny non-fusion checkpoint")
                provider = ClapProvider(config.clap_checkpoint, config.analyzer_config())
                provider.load()
                provider.warmup()
                app.state.embedding_provider = provider
            if config.analysis_callback_url:
                if config.worker_api_key is None or app.state.embedding_provider is None:
                    raise RuntimeError("Callback jobs require WORKER_API_KEY and a ready embedding provider")
                app.state.jobs = DurableJobs(config.jobs_directory, lambda payload: process_job(app, payload))
                app.state.jobs.start()
            warmup_melody()
            yield
        finally:
            if app.state.jobs is not None:
                app.state.jobs.close()
            if storage is None:
                app.state.storage.close()

    app = FastAPI(title="SameEnergyLoops Analysis Worker", version=WORKER_VERSION, lifespan=lifespan)

    @app.exception_handler(WorkerError)
    async def worker_error_handler(request, exc):
        return JSONResponse(status_code=exc.status_code,
                            content={"error": {"code": exc.code, "message": str(exc)}})

    @app.get("/health")
    async def health():
        # Liveness: no remote bucket query and no analysis slot required.
        provider = app.state.embedding_provider
        return {"status": "ok", "workerVersion": WORKER_VERSION, "analysisVersion": ANALYSIS_VERSION,
                "melody": {"ready": True, "version": MELODY_VERSION},
                "embeddings": {"ready": provider is not None, "model": provider.model_id if provider else None,
                               "modelVersion": provider.model_version if provider else None,
                               "dimensions": provider.dimensions if provider else None,
                               "pooling": provider.pooling if provider else None},
                "jobs": {"enabled": app.state.jobs is not None and app.state.jobs.thread.is_alive(), "callbackUrl": str(app.state.settings.analysis_callback_url) if app.state.settings.analysis_callback_url else None}}

    def authorize_jobs(authorization):
        config = app.state.settings
        if config.worker_api_key is None or not authorization or not secrets.compare_digest(authorization.encode(), ("Bearer " + config.worker_api_key.get_secret_value()).encode()):
            raise HTTPException(status_code=401, detail="Invalid bearer token")
        if app.state.jobs is None or not app.state.jobs.thread.is_alive():
            raise HTTPException(status_code=503, detail="Configure ANALYSIS_CALLBACK_URL to enable durable callback jobs")

    @app.post("/jobs", status_code=202)
    def submit_job(payload: JobRequest, authorization: str | None = Header(default=None)):
        authorize_jobs(authorization)
        config = app.state.settings
        if str(payload.callback_url).rstrip("/") != str(config.analysis_callback_url).rstrip("/"):
            raise HTTPException(status_code=422, detail="Unexpected callback destination")
        target = urlparse(str(payload.waveform_url))
        endpoint = urlparse(str(config.r2_endpoint_url))
        if target.scheme != "https" or not target.hostname or not endpoint.hostname or not (target.hostname == endpoint.hostname or target.hostname.endswith("." + endpoint.hostname)):
            raise HTTPException(status_code=422, detail="Unexpected waveform destination")
        if Path(payload.filename).suffix.lower().lstrip(".") not in config.analyzer_config().allowed_extensions:
            raise HTTPException(status_code=422, detail="Unsupported audio extension")
        try:
            return {"jobId": payload.job_id, "state": app.state.jobs.submit(payload)}
        except JobConflict:
            raise HTTPException(status_code=409, detail="Another job is active or this job has conflicting parameters")

    @app.get("/jobs/{job_id}")
    def job_status(job_id: str, authorization: str | None = Header(default=None)):
        authorize_jobs(authorization)
        state = app.state.jobs.status(job_id)
        if state is None:
            raise HTTPException(status_code=404, detail="Job not found")
        return {"jobId": job_id, "state": state}

    @app.post("/analyze", response_model=AnalyzeResponse)
    def analyze_object(payload: AnalyzeRequest, authorization: str | None = Header(default=None)):
        config = app.state.settings
        if config.worker_api_key is not None:
            expected = "Bearer " + config.worker_api_key.get_secret_value()
            if authorization is None or not secrets.compare_digest(authorization.encode(), expected.encode()):
                raise HTTPException(status_code=401, detail="Invalid bearer token", headers={"WWW-Authenticate": "Bearer"})
        analyzer_config = config.analyzer_config()
        extension = Path(payload.filename or payload.object_key).suffix.lower().lstrip(".")
        if extension not in analyzer_config.allowed_extensions:
            raise WorkerError(422, "UNSUPPORTED_FORMAT", "Provide a supported audio extension in objectKey or filename")
        if not app.state.slots.acquire(blocking=False):
            raise HTTPException(status_code=503, detail="Worker is busy; retry later", headers={"Retry-After": "5"})
        try:
            with TemporaryDirectory(prefix="audio-worker-") as directory:
                root = Path(directory)
                # Only the validated extension reaches the local path, never the object key.
                audio = root / f"source.{extension}"
                app.state.storage.download(payload.object_key, audio)
                result = analyze(audio, output=root / "analysis.json", artifact_root=root,
                                 asset_id=payload.asset_id, config=analyzer_config,
                                 embedding_provider=app.state.embedding_provider)
                if app.state.embedding_provider is not None and result.embedding is None:
                    raise WorkerError(503, "EMBEDDING_FAILED", "Audio embedding failed; no feature-only fallback was used")
                waveform = Waveform.model_validate_json((root / result.artifacts.waveform).read_text())
                # Copy all response data into memory before temporary files are deleted.
                return AnalyzeResponse(analysis=result, waveform=waveform)
        except WorkerError:
            raise
        except AnalysisError as exc:
            logger.warning("Audio analysis rejected: %s", exc)
            raise WorkerError(422, "INVALID_AUDIO", "Audio could not be decoded or violates analysis limits") from exc
        except Exception as exc:
            logger.exception("Audio analysis failed")
            raise WorkerError(500, "ANALYSIS_FAILED", "Audio analysis failed") from exc
        finally:
            app.state.slots.release()

    def authorize_melody(authorization):
        config = app.state.settings
        if config.worker_api_key is not None:
            expected = "Bearer " + config.worker_api_key.get_secret_value()
            if authorization is None or not secrets.compare_digest(authorization.encode(), expected.encode()):
                raise HTTPException(status_code=401, detail="Invalid bearer token")
        if not app.state.slots.acquire(blocking=False):
            raise HTTPException(status_code=503, detail="Worker is busy; retry later", headers={"Retry-After": "5"})

    @app.post("/melody/analyze")
    def melody_object(payload: MelodyRequest, authorization: str | None = Header(default=None)):
        authorize_melody(authorization)
        try:
            config = app.state.settings.analyzer_config()
            if payload.query:
                config = config.model_copy(update={"max_duration_seconds": 30.1})
            extension = Path(payload.filename or payload.object_key).suffix.lower().lstrip(".")
            if extension not in config.allowed_extensions:
                raise WorkerError(422, "UNSUPPORTED_FORMAT", "Unsupported audio extension")
            with TemporaryDirectory(prefix="melody-") as directory:
                path = Path(directory) / f"source.{extension}"
                app.state.storage.download(payload.object_key, path)
                source = inspect(path, config)
                y, *_ = decode(path, Path(directory) / "decoded.wav", source, config)
                melody = extract_melody(y, config.sample_rate, query=payload.query)
                return {"melody": melody.model_dump(by_alias=True), "duration": len(y) / config.sample_rate}
        except (ValueError, AnalysisError) as exc:
            raise WorkerError(422, "INVALID_MELODY", str(exc)) from exc
        finally:
            app.state.slots.release()

    @app.post("/melody/match")
    def melody_match(payload: MelodyMatchRequest, authorization: str | None = Header(default=None)):
        authorize_melody(authorization)
        try:
            if not 8 <= len(payload.query.frames) <= 121:
                raise WorkerError(422, "INVALID_MELODY", "Query must contain 2–30 seconds of melody")
            matches = []
            for candidate in payload.candidates:
                result = match_melody(payload.query, candidate.melody)
                if result is not None:
                    matches.append({"id": candidate.id, **result})
            return {"matches": sorted(matches, key=lambda row: row["distance"])}
        finally:
            app.state.slots.release()

    return app


app = create_app()
