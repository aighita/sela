"""Versioned query-by-humming baseline, independent of CLAP/timbre embeddings.

Monophonic pYIN queries are aligned to harmonic chroma sequences from the
catalog. This is not a trained polyphonic melody-recognition model.
"""
import librosa
import numpy as np
from numba import njit
from .models import MelodyAnalysis as Melody

VERSION = "pyin-query-harmonic-cqt-dtw-v1"
STEP = 0.25
SR = 22050
HOP = 512


def _pack(chroma, duration):
    # Keep rests and absolute time: removing unvoiced frames corrupts alignment.
    count = min(2400, int(np.ceil(duration / STEP)))
    rows = np.zeros((count, 12))
    times = librosa.frames_to_time(np.arange(chroma.shape[1]), sr=SR, hop_length=HOP)
    for index in range(count):
        block = chroma[:, (times >= index * STEP) & (times < (index + 1) * STEP)]
        if block.size:
            rows[index] = block.mean(axis=1)
    norms = np.linalg.norm(rows, axis=1, keepdims=True)
    rows /= np.maximum(norms, 1e-8)
    return Melody(frames=np.rint(rows * 255).astype(int).tolist())


def extract(y, sample_rate, *, query=False):
    y = librosa.resample(y, orig_sr=sample_rate, target_sr=SR)
    duration = len(y) / SR
    if duration < 0.5 or np.sqrt(np.mean(y * y)) < 0.001:
        if query:
            raise ValueError("No clear melody detected. Hum several notes for at least 3 seconds.")
        return Melody(frames=[])
    if query:
        if duration > 30.1:
            raise ValueError("Hum recordings must be at most 30 seconds")
        f0, voiced, probability = librosa.pyin(y, sr=SR, hop_length=HOP,
            fmin=65.4, fmax=1046.5, frame_length=2048)
        valid = voiced & np.isfinite(f0) & (probability >= 0.15)
        chroma = np.zeros((12, len(f0)))
        midi = librosa.hz_to_midi(np.where(valid, f0, 440))
        for pitch in range(12):
            distance = np.abs((midi - pitch + 6) % 12 - 6)
            chroma[pitch] = np.exp(-0.5 * (distance / 0.45) ** 2) * valid
        melody = _pack(chroma, duration)
        rows = np.asarray(melody.frames)
        active = np.flatnonzero(rows.max(axis=1) > 0)
        if len(active) < 8 or len(active) / len(rows) < 0.35 or len(set(rows[active].argmax(axis=1))) < 3:
            raise ValueError("Not enough clear notes. Hum a changing melody for 3–15 seconds without accompaniment.")
        # Preserve the offset only in catalog rows, not a query's leading silence.
        melody.frames = melody.frames[active[0]:active[-1] + 1]
        return melody
    harmonic = librosa.effects.harmonic(y)
    chroma = librosa.feature.chroma_cqt(y=harmonic, sr=SR, hop_length=HOP, norm=None)
    energy = librosa.feature.rms(y=harmonic, hop_length=HOP)[0]
    chroma[:, energy[:chroma.shape[1]] < max(0.001, float(energy.max()) * 0.03)] = 0
    return _pack(chroma, duration)


@njit
def _align(query, reference):
    """Subsequence DTW with 1:1, 1:2, 2:1 steps; no arbitrary note repeats.

    Costs are per consumed query frame. A single global chromatic shift is
    applied outside this function, preserving melodic order and interval shape.
    """
    n, m = len(query), len(reference)
    costs = 1.0 - query @ reference.T
    d = np.full((n + 1, m + 1), np.inf)
    starts = np.zeros((n + 1, m + 1), dtype=np.int32)
    d[0, :] = 0
    for j in range(m + 1):
        starts[0, j] = j
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            best = d[i - 1, j - 1] + costs[i - 1, j - 1]
            start = starts[i - 1, j - 1]
            if j >= 2:
                candidate = d[i - 1, j - 2] + (costs[i - 1, j - 1] + costs[i - 1, j - 2]) / 2
                if candidate < best:
                    best, start = candidate, starts[i - 1, j - 2]
            if i >= 2:
                candidate = d[i - 2, j - 1] + costs[i - 1, j - 1] + costs[i - 2, j - 1]
                if candidate < best:
                    best, start = candidate, starts[i - 2, j - 1]
            d[i, j], starts[i, j] = best, start
    end = np.argmin(d[n, 1:]) + 1
    return d[n, end] / n, starts[n, end], end


def match(query: Melody, reference: Melody):
    if len(query.frames) < 8 or len(reference.frames) < len(query.frames) / 2:
        return None
    def normalized(frames):
        x = np.asarray(frames, dtype=np.float64)
        return x / np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-8)
    q, r = normalized(query.frames), normalized(reference.frames)
    if np.count_nonzero(r.max(axis=1)) < 8:
        return None
    best = None
    for shift in range(12):
        cost, start, end = _align(np.ascontiguousarray(np.roll(q, shift, axis=1)), r)
        if np.isfinite(cost) and (best is None or cost < best[0]):
            best = (float(cost), int(start), int(end), shift)
    if best is None:
        return None
    cost, start, end, shift = best
    return {"distance": max(0.0, cost), "startSeconds": start * STEP,
            "endSeconds": end * STEP, "transposeSemitones": shift if shift <= 6 else shift - 12}


def warmup():
    # Exercise both extractors and compile alignment before advertising readiness.
    # No additional model checkpoint/download is needed for this baseline.
    t = np.arange(int(SR * 1.5)) / SR
    y = np.concatenate([0.2 * np.sin(2 * np.pi * hz * t) for hz in (261.63, 329.63, 392.0)])
    query = extract(y, SR, query=True)
    reference = extract(y, SR)
    if match(query, reference) is None:
        raise RuntimeError("Melody startup inference failed")
