import type { AudioSample } from "./exploration";
import { encodeWav } from "./hum";

/** Deterministic, synthesized fixture previews. Never presented as source audio. */
export function synthesizeDemo(sample: AudioSample): Blob {
  const rate = 22050;
  const frames = Math.ceil(sample.duration * rate);
  const data = new Float32Array(frames);
  const beat = 60 / (sample.analysis.rhythm.mapBpm ?? 100);
  const root = 440 * 2 ** (((sample.analysis.tonal.pitchClass ?? 0) + (sample.category === "Bass" ? 36 : 60) - 69) / 12);
  const intervals = sample.analysis.tonal.mode === "minor" ? [0, 3, 7, 10] : [0, 4, 7, 11];
  let seed = Number(sample.id.slice(5)) + 1;
  const noise = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2147483648 - 1; };
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    const step = Math.floor(t / beat);
    const phase = t % beat;
    const frequency = root * 2 ** (intervals[step % 4] / 12);
    let value = 0;
    if (sample.category === "Drums") {
      const kick = Math.sin(2 * Math.PI * (48 * phase + 8 * (1 - Math.exp(-phase * 30)))) * Math.exp(-phase * 16);
      const halfBeat = t % (beat / 2);
      value = 0.55 * kick + 0.12 * noise() * Math.exp(-halfBeat * 70);
      if (step % 2) value += 0.25 * noise() * Math.exp(-phase * 22);
    } else if (sample.category === "Bass") value = (Math.sin(2 * Math.PI * frequency * t) + 0.2 * Math.sin(4 * Math.PI * frequency * t)) * Math.exp(-phase * 3) * 0.45;
    else if (sample.category === "Keys") {
      for (const interval of intervals.slice(0, 3)) value += Math.sin(2 * Math.PI * root * 2 ** (interval / 12) * t) * Math.exp(-phase * 4) * 0.13;
    } else value = Math.sin(2 * Math.PI * frequency * t + Math.sin(t * 1.7) * 2) * 0.2 + noise() * 0.03;
    const envelope = Math.min(1, t / 0.015, (sample.duration - t) / 0.025);
    data[i] = Math.max(-0.85, Math.min(0.85, value * Math.max(0, envelope)));
  }
  return encodeWav([data], rate);
}
