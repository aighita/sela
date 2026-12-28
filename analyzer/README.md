# SameEnergyLoops analyzer (SELA)

Local Python audio analysis MVP following `docs/content/analysis`. FFprobe inspects
the original and FFmpeg decodes WAV, FLAC, MP3, AAC/M4A, and OGG/Opus. Analysis
produces the canonical versioned JSON plus a mono waveform artifact. The package
has no remote-service credentials and performs no uploads or indexing.

## Setup

Run these commands from the repository root. Python 3.11+ and FFmpeg/FFprobe
with the `ebur128` filter are required. Python 3.11/3.12 is recommended for the
optional CLAP dependency stack.

```sh
python3 -m venv analyzer/.venv
source analyzer/.venv/bin/activate
python3 -m pip install -e ./analyzer
sela analyze data/fma_small/149/149623.mp3 \
  --output analyzer/output/analysis.json --verbose
```

Always install into the virtual environment. The local `.venv` and generated
`output/` directory are ignored. The install creates the `sela` package and CLI
at version `0.1.0`; both `sela` and `python3 -m sela` work from any directory.
Relative input/output paths are resolved from the current directory.

## Build a standalone distribution

With the analyzer virtual environment active, run from the repository root:

```sh
python3 -m pip install build
python3 -m build ./analyzer
```

This produces `analyzer/dist/sela-0.1.0-py3-none-any.whl` and
`analyzer/dist/sela-0.1.0.tar.gz`. Install the wheel into any Python 3.11+
virtual environment with `python3 -m pip install /path/to/sela-0.1.0-py3-none-any.whl`.
FFmpeg/FFprobe must also be available on `PATH`. Verify with `sela --version`.
Dependencies come from `requirements.txt`; optional CLAP is available with
`python3 -m pip install -e './analyzer[clap]'`.

Use the Python API with `from sela.pipeline import analyze_file` and
`result = analyze_file('song.mp3', output='analysis.json')`.
The package release version is independent of the unchanged `analysis-v1.0.0`
output schema. The wheel contains only the `sela` library, not the worker,
batch scripts, tests, data, or repository configuration.

Equivalent script:

```sh
analyzer/.venv/bin/python analyzer/scripts/analyze_file.py song.mp3 --output analyzer/output/analysis.json
```

Analyze the first 50 MP3 files under `data/fma_small`, ordered by relative path:

```sh
analyzer/.venv/bin/python analyzer/scripts/analyze_fma_small.py
```

Results go to `data/fma_small_analyzed`, preserving the source subdirectories
(for example `000/000002.json`). Waveform artifact paths are relative to this
output root. `summary.json` records successes, warnings, and failures after each
file. The batch continues if an individual file fails and exits with status 1
if any failed. Re-running overwrites the same output paths. Use `--dry-run` to
list the selected files, or `--limit`, `--input`, and `--output` to override defaults.

## Output and configuration

The output uses camelCase keys and `analysis-v1.0.0`. It includes source metadata,
BPM, map BPM, beat timestamps, half/double tempo candidates, onsets, key/mode,
tuning, 12-bin chroma, integrated LUFS, loudness range, RMS/crest factor, spectral
descriptors, optional embeddings/fingerprints, warnings, and processing timings.
Generate the JSON Schema with:

```sh
analyzer/.venv/bin/python -m sela schema --output analyzer/output/analysis.schema.json
```

Waveform paths are relative to `--artifact-root` (default: analysis JSON's parent):
`audio/<assetId>/analysis/analysis-v1.0.0/waveform-v1.json`. By default asset IDs
are SHA-256 hashes of the original file; `--asset-id asset_123` overrides this.
Successful retries atomically replace the same JSON/artifact paths. Processing
timestamps/timings change on retry. Originals are never intentionally overwritten.

`--config config.json` accepts fields from `AnalyzerConfig`, for example:

```json
{
  "max_file_bytes": 250000000,
  "max_duration_seconds": 600,
  "min_duration_seconds": 1,
  "waveform_points": 256,
  "min_bpm_confidence": 0.2,
  "min_key_confidence": 0.3
}
```

Minimum duration produces an `AUDIO_TOO_SHORT` warning; file-size, maximum
duration, channel-count and decoded-size limits reject the input. Commands use
argument arrays, bounded timeouts, and temporary decoded files which are cleaned
up on success or failure. Corrupt/unsupported inputs exit with status 1 and an
explicit JSON error on stderr. Successful CLI calls print a small JSON summary.

## Analysis behavior

General MIR uses float32 mono at 44.1 kHz. Rhythm uses onset autocorrelation and
librosa beat tracking. Key uses harmonic separation, tuning-aware chroma, and
explicit Krumhansl-Kessler profiles. Confidence scores are heuristic strengths,
not calibrated probabilities. Sparse/silent audio has nullable BPM; unpitched or
ambiguous audio has nullable key/mode. Drum transients are suppressed before key
estimation. A short excerpt cannot always establish tempo or key.

Loudness uses FFmpeg's EBU R128 scanner on the decoded original channel structure,
before mono downmix. Below-gate loudness and very short clips return null. LRA
on brief material has limited meaning. RMS fields describe mono frames; crest
factor uses original-channel sample peak/global RMS. Mono downmix can cancel
opposite-phase channels; their original-channel loudness is still retained.
Clipping warnings use sample peaks, not true-peak oversampling.

`overallConfidence` is the mean rhythm/key strength, including zero for unknown
results. `--verbose` emits JSON metrics with per-module durations on stderr.
No spectrogram is generated in the MVP.

## Optional embeddings and fingerprints

The `EmbeddingProvider` protocol is model neutral. Vectors must be finite, match
the declared dimension, and have nonzero norm; the pipeline normalizes them and
persists model ID, exact model version, dimensions, and pooling identity.

The optional CLAP extra pins upstream source revision `1fd4c37df5ffbfcfbad5415c170bc66cf94c9994`,
NumPy 1.26.x and the Transformers 4 API. The PyPI 1.1.6 wheel still pins NumPy
1.23.5; this source revision fixes that requirement without bypassing pip's resolver.
Use Python 3.11/3.12 for this environment; the core analyzer
can still use NumPy 2.x without the extra. Docker uses an isolated Python 3.12
environment with CPU-only PyTorch.

The included LAION CLAP adapter uses a **local HTSAT-tiny non-fusion checkpoint**,
CPU inference and adapter-owned 48 kHz preprocessing. No checkpoint is downloaded
automatically. Install the heavy dependencies only if needed:

```sh
analyzer/.venv/bin/python -m pip install -e './analyzer[clap]'
analyzer/.venv/bin/python -m sela analyze song.mp3 \
  --output analyzer/output/analysis.json \
  --embedding-provider clap --clap-checkpoint /path/to/checkpoint.pt
```

Use a trusted checkpoint, matching the adapter architecture. Its SHA-256 hash is
stored as `modelVersion`. Checkpoint terms must be reviewed before production.
MERT and MuQ adapters/model benchmarking are deferred until a model is selected.

`--fingerprint` runs optional Chromaprint `fpcalc` if installed. Fingerprints stay
separate from embeddings. Optional module failures add `EMBEDDING_FAILED` or
`FINGERPRINT_FAILED` while deterministic analysis completes.

## Verification and scope

```sh
analyzer/.venv/bin/python -m unittest discover -s analyzer/tests -v
```

Tests synthesize repeatable tempo/key fixtures and cover silence, corruption,
input limits, source protection, stereo loudness, all supported formats,
embedding validation, partial success, waveform peaks, and artifact idempotency.

This implements the local analyzer milestone and adapter extension points.
Convex job claiming, R2 transport, Typesense indexing, hosted workers, corpus
benchmarks and human evaluation of embedding neighborhoods are subsequent
integration milestones. See `licenses.json` for dependency/model tracking.
