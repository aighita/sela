"""SELA MIR heuristics. Confidence scores are strengths, not calibrated probabilities."""
import math

import librosa
import numpy as np

from .config import AnalyzerConfig
from .models import BpmCandidate, RhythmAnalysis, SpectralAnalysis, TonalAnalysis, Waveform

HOP = 512
PITCH_NAMES = ("C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B")
# Krumhansl-Kessler major/minor pitch-class profiles, tonic first.
MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])


def normalize_map_bpm(bpm: float, low: float = 70, high: float = 180) -> float:
    if not math.isfinite(bpm) or bpm <= 0 or low <= 0 or high < 2*low:
        raise ValueError("Invalid BPM or mapping range")
    while bpm < low:
        bpm *= 2
    while bpm > high:
        bpm /= 2
    return bpm


def waveform(y: np.ndarray, points: int) -> Waveform:
    if not len(y) or points < 1:
        raise ValueError("Waveform requires samples and a positive point count")
    edges = np.linspace(0, len(y), points+1, dtype=int)
    peaks = [float(np.max(np.abs(y[a:b]))) if b > a else 0.0
             for a, b in zip(edges[:-1], edges[1:])]
    return Waveform(points=points, peaks=peaks)


def rhythm(y: np.ndarray, config: AnalyzerConfig) -> tuple[RhythmAnalysis, list[str]]:
    sr = config.sample_rate
    duration = len(y)/sr
    if np.sqrt(np.mean(y.astype(np.float64)**2)) < config.near_silent_rms:
        return RhythmAnalysis(), ["LOW_BPM_CONFIDENCE"]
    env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP)
    onsets = librosa.onset.onset_detect(onset_envelope=env, sr=sr, hop_length=HOP)
    result = RhythmAnalysis(onset_count=len(onsets), onset_rate=len(onsets)/duration)
    if len(onsets) < 3 or duration < 2 or np.max(env) <= 0:
        return result, ["LOW_BPM_CONFIDENCE"]
    tempo, beat_frames = librosa.beat.beat_track(onset_envelope=env, sr=sr,
                                               hop_length=HOP, trim=True)
    bpm = float(np.asarray(tempo).reshape(-1)[0])
    if bpm <= 0 or len(beat_frames) < 3:
        return result, ["LOW_BPM_CONFIDENCE"]
    centered = env.astype(np.float64) - np.mean(env)
    ac = librosa.autocorrelate(centered, max_size=min(len(env), int(4*sr/HOP)))
    base = float(ac[0])

    def strength(candidate):
        lag = round(60*sr/(HOP*candidate))
        if base <= 0 or lag >= len(ac):
            return 0.0
        # Allow one frame of lag quantization error.
        return float(np.clip(np.max(ac[max(1, lag-1):lag+2])/base, 0, 1))

    candidate_bpms = [bpm] + [v for v in (bpm/2, bpm*2) if 30 <= v <= 300]
    result.candidates = [BpmCandidate(bpm=v, score=strength(v)) for v in candidate_bpms]
    intervals = np.diff(beat_frames)
    consistency = float(np.clip(1 - np.std(intervals)/np.mean(intervals), 0, 1))
    confidence = strength(bpm)*consistency*min(1, len(beat_frames)/8)
    result.confidence = confidence
    result.beats = [float(t) for t in librosa.frames_to_time(beat_frames, sr=sr, hop_length=HOP)
                    if t < duration]
    warnings = []
    if confidence < config.min_bpm_confidence:
        warnings.append("LOW_BPM_CONFIDENCE")
    else:
        result.bpm = bpm
        result.map_bpm = normalize_map_bpm(bpm, config.map_bpm_min, config.map_bpm_max)
    if any(c.score >= max(0.15, strength(bpm)*0.8) for c in result.candidates[1:]):
        warnings.append("BPM_HALF_DOUBLE_AMBIGUITY")
    return result, warnings


def tonal(y: np.ndarray, config: AnalyzerConfig) -> tuple[TonalAnalysis, list[str]]:
    unknown = ["LOW_KEY_CONFIDENCE", "ATONAL_OR_AMBIGUOUS"]
    if len(y)/config.sample_rate < 1 or np.sqrt(np.mean(y.astype(np.float64)**2)) < config.near_silent_rms:
        return TonalAnalysis(), unknown
    # Harmonic separation suppresses broadband transients before key estimation.
    magnitude = np.abs(librosa.stft(y, n_fft=4096, hop_length=1024))
    if float(np.median(librosa.feature.spectral_flatness(S=magnitude))) > 0.25:
        return TonalAnalysis(), unknown
    harmonic, _ = librosa.decompose.hpss(magnitude, margin=2)
    energy_ratio = float(np.sum(harmonic**2)/max(float(np.sum(magnitude**2)), 1e-20))
    tuning = float(librosa.estimate_tuning(S=harmonic, sr=config.sample_rate, n_fft=4096))
    chroma = librosa.feature.chroma_stft(S=harmonic**2, sr=config.sample_rate,
                                        n_fft=4096, tuning=tuning, norm=None)
    mean = np.mean(chroma, axis=1).astype(np.float64)
    total = float(np.sum(mean))
    if total <= 1e-20:
        return TonalAnalysis(), unknown
    mean /= total
    result = TonalAnalysis(chroma_mean=mean.tolist())
    if np.std(mean) < 1e-6:
        return result, unknown
    scored = [(float(np.corrcoef(mean, np.roll(profile, pc))[0, 1]), pc, mode)
              for mode, profile in (("major", MAJOR), ("minor", MINOR)) for pc in range(12)]
    scored.sort(reverse=True)
    best, pc, mode = scored[0]
    gap = best-scored[1][0]
    confidence = float(np.clip(max(0, best)*min(1, gap/0.15)*min(1, energy_ratio/0.2), 0, 1))
    # A single pitch or a uniform spectrum cannot establish a musical key.
    active_bins = int(np.count_nonzero(mean >= max(mean)*0.2))
    result.confidence = confidence
    if confidence < config.min_key_confidence or energy_ratio < 0.08 or active_bins < 3:
        return result, unknown
    result.key, result.pitch_class, result.mode = PITCH_NAMES[pc], pc, mode
    result.is_tonal = True
    result.tuning_hz = 440*2**(tuning/12)
    return result, []


def spectral(y: np.ndarray, sr: int) -> SpectralAnalysis:
    magnitude = np.abs(librosa.stft(y, n_fft=2048, hop_length=HOP))
    centroid = librosa.feature.spectral_centroid(S=magnitude, sr=sr)
    return SpectralAnalysis(
        centroid_mean_hz=float(np.mean(centroid)), centroid_std_hz=float(np.std(centroid)),
        bandwidth_mean_hz=float(np.mean(librosa.feature.spectral_bandwidth(S=magnitude, sr=sr))),
        rolloff_mean_hz=float(np.mean(librosa.feature.spectral_rolloff(S=magnitude, sr=sr))),
        zero_crossing_rate_mean=float(np.mean(librosa.feature.zero_crossing_rate(y, hop_length=HOP))))
