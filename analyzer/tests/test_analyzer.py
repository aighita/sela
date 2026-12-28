import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

import numpy as np
import soundfile as sf
from pydantic import ValidationError

from sela import ANALYSIS_VERSION
from sela.config import AnalyzerConfig
from sela.embeddings import embedding
from sela.features import normalize_map_bpm, rhythm, tonal, waveform
from sela.media import AnalysisError
from sela.models import AnalysisResult, EmbeddingAnalysis
from sela.pipeline import analyze_file, artifact_path

SR = 44100


def click_track(seconds=12, bpm=120):
    y = np.zeros(int(SR*seconds), dtype=np.float32)
    rng = np.random.default_rng(42)
    pulse = rng.normal(size=1024)*np.exp(-np.arange(1024)/120)*0.3
    for t in np.arange(0.25, seconds-0.05, 60/bpm):
        start = int(t*SR)
        y[start:start+len(pulse)] += pulse
    return y


def c_major(seconds=6):
    t = np.arange(int(SR*seconds))/SR
    y = np.zeros(len(t))
    for hz, amplitude in ((261.6256, 0.24), (329.6276, 0.16), (391.9954, 0.18)):
        for harmonic in (1, 2, 3):
            y += amplitude/harmonic*np.sin(2*np.pi*hz*harmonic*t)
    return (y*np.minimum(1, t*5)*np.minimum(1, (seconds-t)*5)).astype(np.float32)


class StubProvider:
    model_id = "tests/stub"
    model_version = "test-v1"
    dimensions = 3
    pooling = "test"

    def embed_audio(self, path):
        return np.array([3, 4, 0])


class PureTests(unittest.TestCase):
    def test_bpm_mapping(self):
        for bpm in (20.5, 70.1, 127.86, 220, 400):
            mapped = normalize_map_bpm(bpm)
            self.assertTrue(70 <= mapped <= 180)
            self.assertAlmostEqual(np.log2(mapped/bpm) % 1, 0)
        for invalid in (0, -1, float("nan"), float("inf")):
            with self.assertRaises(ValueError):
                normalize_map_bpm(invalid)

    def test_waveform_preserves_peaks_and_silence(self):
        result = waveform(np.array([0, -0.8, 0.2, 0.1]), 2)
        self.assertEqual(result.peaks, [0.8, 0.2])
        self.assertEqual(waveform(np.zeros(2), 8).peaks, [0]*8)

    def test_embedding_normalization_and_validation(self):
        result = embedding(StubProvider(), Path("unused"))
        self.assertEqual(result.vector, [0.6, 0.8, 0])
        self.assertEqual(result.model_version, "test-v1")
        with self.assertRaises(ValidationError):
            EmbeddingAnalysis(model="test", model_version="1", dimensions=3, vector=[1, 0])
        with self.assertRaises(ValidationError):
            EmbeddingAnalysis(model="test", model_version="1", dimensions=1, vector=[float("nan")])
        class Zero(StubProvider):
            def embed_audio(self, path):
                return np.zeros(3)
        with self.assertRaises(ValueError):
            embedding(Zero(), Path("unused"))

    def test_config_and_artifact_paths(self):
        self.assertIn(ANALYSIS_VERSION, artifact_path("asset_123").parts)
        for invalid in ("../escape", "a/b", "", "a b"):
            with self.assertRaises(AnalysisError):
                artifact_path(invalid)
        with self.assertRaises(ValidationError):
            AnalyzerConfig(map_bpm_min=100, map_bpm_max=110)
        with self.assertRaises(ValidationError):
            AnalyzerConfig(min_duration_seconds=10, max_duration_seconds=5)

    def test_silent_audio_is_unknown(self):
        y = np.zeros(SR*2, dtype=np.float32)
        r, _ = rhythm(y, AnalyzerConfig())
        t, _ = tonal(y, AnalyzerConfig())
        self.assertIsNone(r.bpm)
        self.assertEqual(r.beats, [])
        self.assertIsNone(t.key)
        self.assertFalse(t.is_tonal)

    def test_noise_cannot_establish_a_key(self):
        noise = np.random.default_rng(17).normal(0, 0.1, SR*3).astype(np.float32)
        result, _ = tonal(noise, AnalyzerConfig())
        self.assertFalse(result.is_tonal)
        self.assertIsNone(result.key)

    def test_known_tempo_range_and_candidates(self):
        result, _ = rhythm(click_track(), AnalyzerConfig())
        self.assertIsNotNone(result.bpm)
        self.assertTrue(118 <= result.bpm <= 122)
        self.assertGreater(len(result.beats), 15)
        self.assertTrue(all(a < b for a, b in zip(result.beats, result.beats[1:])))
        self.assertAlmostEqual(result.candidates[1].bpm, result.bpm/2)

    def test_known_major_key_and_drum_nullability(self):
        result, _ = tonal(c_major(), AnalyzerConfig())
        self.assertTrue(result.is_tonal)
        self.assertEqual((result.pitch_class, result.mode), (0, "major"))
        self.assertAlmostEqual(sum(result.chroma_mean), 1)
        drums, _ = tonal(click_track(), AnalyzerConfig())
        self.assertIsNone(drums.key)


@unittest.skipUnless(shutil.which("ffmpeg") and shutil.which("ffprobe"), "FFmpeg required")
class PipelineTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.audio = self.root/"tone with spaces.wav"
        sf.write(self.audio, c_major(4), SR, subtype="FLOAT")
        self.output = self.root/"output"/"analysis.json"

    def test_canonical_result_artifacts_and_retry(self):
        result = analyze_file(self.audio, output=self.output, embedding_provider=StubProvider())
        payload = json.loads(self.output.read_text())
        validated = AnalysisResult.model_validate(payload)
        self.assertEqual(validated.asset_id, result.asset_id)
        self.assertEqual(payload["source"]["sampleRate"], SR)
        self.assertIsNotNone(result.dynamics.integrated_lufs)
        peaks = json.loads((self.output.parent/result.artifacts.waveform).read_text())
        self.assertEqual(len(peaks["peaks"]), 256)
        repeated = analyze_file(self.audio, output=self.output)
        self.assertEqual(repeated.artifacts.waveform, result.artifacts.waveform)
        self.assertEqual(len(list(self.output.parent.rglob("waveform-v1.json"))), 1)
        self.assertFalse(list(self.output.parent.rglob("*.tmp")))

    def test_optional_module_failure_is_partial_success(self):
        class Broken(StubProvider):
            def embed_audio(self, path):
                raise RuntimeError("intentional test failure")
        result = analyze_file(self.audio, output=self.output, embedding_provider=Broken(), fingerprint=True,
                              config=AnalyzerConfig(fpcalc="missing-fpcalc-test"))
        self.assertIsNone(result.embedding)
        self.assertIsNone(result.fingerprint)
        self.assertIn("EMBEDDING_FAILED", result.quality.warnings)
        self.assertIn("FINGERPRINT_FAILED", result.quality.warnings)
        self.assertTrue(self.output.exists())

    def test_limits_corruption_and_source_overwrite(self):
        for config in (AnalyzerConfig(max_file_bytes=10), AnalyzerConfig(max_duration_seconds=1),
                       AnalyzerConfig(max_decoded_bytes=1024)):
            with self.assertRaises(AnalysisError):
                analyze_file(self.audio, output=self.output, config=config)
        with self.assertRaises(AnalysisError):
            analyze_file(self.audio, output=self.audio)
        bad = self.root/"corrupt.wav"
        bad.write_bytes(b"not audio")
        with self.assertRaises(AnalysisError):
            analyze_file(bad, output=self.output)

    def test_silence_short_audio_and_original_stereo_loudness(self):
        silent = self.root/"silent.wav"
        sf.write(silent, np.zeros(SR//4), SR)
        result = analyze_file(silent, output=self.output)
        self.assertIn("AUDIO_TOO_SHORT", result.quality.warnings)
        self.assertIn("AUDIO_NEAR_SILENT", result.quality.warnings)
        self.assertIsNone(result.dynamics.integrated_lufs)
        self.assertIsNone(result.rhythm.bpm)
        stereo = self.root/"stereo.wav"
        signal = c_major(4)
        sf.write(stereo, np.column_stack([signal, -signal]), SR, subtype="FLOAT")
        result = analyze_file(stereo, output=self.output)
        self.assertEqual(result.source.channels, 2)
        self.assertIsNotNone(result.dynamics.integrated_lufs)
        self.assertGreater(result.dynamics.crest_factor, 1)

    def test_supported_formats(self):
        codecs = {"flac": "flac", "mp3": "libmp3lame", "m4a": "aac", "aac": "aac",
                  "ogg": "libvorbis", "opus": "libopus"}
        for extension, codec in codecs.items():
            with self.subTest(extension=extension):
                target = self.root/f"converted.{extension}"
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(self.audio),
                                "-c:a", codec, str(target)], check=True, capture_output=True)
                result = analyze_file(target, output=self.output)
                self.assertGreater(result.source.duration_seconds, 3.9)
                self.assertIsNotNone(result.dynamics.integrated_lufs)


if __name__ == "__main__":
    unittest.main()
