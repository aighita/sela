"""SELA model adapters; heavy model dependencies are imported only on use."""
import hashlib
import wave
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Protocol
from threading import RLock

import numpy as np

from .config import AnalyzerConfig
from .media import run
from .models import EmbeddingAnalysis


class EmbeddingProvider(Protocol):
    model_id: str
    model_version: str
    dimensions: int
    pooling: str

    def embed_audio(self, audio_path: str) -> np.ndarray: ...


def embedding(provider: EmbeddingProvider, path: Path) -> EmbeddingAnalysis:
    vector = np.asarray(provider.embed_audio(str(path)), dtype=np.float64)
    if vector.ndim != 1 or vector.size != provider.dimensions or not np.isfinite(vector).all():
        raise ValueError("Embedding must be a finite vector with the declared dimensions")
    norm = np.linalg.norm(vector)
    if norm <= 0:
        raise ValueError("Embedding vector has zero norm")
    return EmbeddingAnalysis(model=provider.model_id, model_version=provider.model_version,
                             dimensions=provider.dimensions, pooling=provider.pooling,
                             vector=(vector/norm).tolist())


class ClapProvider:
    """LAION CLAP HTSAT-tiny, CPU, non-fusion. Checkpoint is explicit and local."""
    model_id = "laion/clap-htsat-tiny"
    dimensions = 512
    pooling = "clap-src1fd4c37:mono48k-s16le:local-seed0-rand10s-repeatpad:v2"

    def __init__(self, checkpoint: Path, config: AnalyzerConfig):
        self.checkpoint = checkpoint.resolve()
        if not self.checkpoint.is_file():
            raise ValueError("CLAP checkpoint does not exist")
        with self.checkpoint.open("rb") as handle:
            self.model_version = "sha256:" + hashlib.file_digest(handle, "sha256").hexdigest()
        self.config = config
        self._model = None
        self._lock = RLock()

    def load(self):
        """Load once per process; startup fails if dependencies/weights are missing."""
        import laion_clap
        import torch
        with self._lock:
            if self._model is None:
                model = laion_clap.CLAP_Module(enable_fusion=False, device="cpu", amodel="HTSAT-tiny")
                # Official legacy CLAP checkpoints contain NumPy pickle metadata.
                # This is an operator-selected, trusted model file, NEVER audio or
                # a user upload. Explicit loading avoids PyTorch 2.6+'s changed
                # weights_only default; the download helper pins the known hash.
                checkpoint = torch.load(str(self.checkpoint), map_location="cpu", weights_only=False)
                weights = checkpoint.get("state_dict", checkpoint)
                weights = {key.removeprefix("module."): value for key, value in weights.items()}
                weights.pop("text_branch.embeddings.position_ids", None)
                model.model.load_state_dict(weights, strict=True)
                model.model.eval()
                self._model = model

    def warmup(self):
        """Exercise real inference, including long-audio preprocessing, before readiness."""
        with TemporaryDirectory(prefix="analyzer-clap-warmup-") as temp:
            path = Path(temp) / "warmup.wav"
            tone = (np.sin(2 * np.pi * 440 * np.arange(11 * 48000) / 48000) * 8192).astype("<i2")
            with wave.open(str(path), "wb") as output:
                output.setnchannels(1)
                output.setsampwidth(2)
                output.setframerate(48000)
                output.writeframes(tone.tobytes())
            embedding(self, path)

    def embed_audio(self, audio_path: str) -> np.ndarray:
        import torch
        self.load()
        with TemporaryDirectory(prefix="analyzer-clap-") as temp:
            target = Path(temp)/"embedding.wav"
            run([self.config.ffmpeg, "-nostdin", "-v", "error", "-y", "-i", audio_path,
                 "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "48000", "-c:a", "pcm_s16le",
                 str(target)], self.config)
            # Own cropping rather than enter upstream's broken long-audio branch
            # (np.random.integers is a Generator method, not a module function).
            # This local RNG does not mutate NumPy's process-wide random state.
            with wave.open(str(target), "rb") as source:
                if (source.getnchannels(), source.getsampwidth(), source.getframerate()) != (1, 2, 48000):
                    raise ValueError("Unexpected CLAP preprocessing format")
                max_frames = 10 * 48000
                if source.getnframes() > max_frames:
                    offset = int(np.random.RandomState(0).randint(0, source.getnframes() - max_frames + 1))
                    source.setpos(offset)
                    frames = source.readframes(max_frames)
                    cropped = Path(temp) / "crop.wav"
                    with wave.open(str(cropped), "wb") as output:
                        output.setparams(source.getparams()._replace(nframes=max_frames))
                        output.writeframes(frames)
                    target = cropped
            # CLAP samples crops/padding using NumPy's RNG. Repeated analysis
            # must not change a vector merely because another file ran first.
            with self._lock, torch.inference_mode():
                state = np.random.get_state()
                try:
                    np.random.seed(0)
                    return np.asarray(self._model.get_audio_embedding_from_filelist(
                        x=[str(target)], use_tensor=False))[0]
                finally:
                    np.random.set_state(state)
