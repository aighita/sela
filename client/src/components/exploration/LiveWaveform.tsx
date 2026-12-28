"use client";

import { useEffect, useRef } from "react";

export function LiveWaveform({ analyser, playing }: { analyser: AnalyserNode | null; playing: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const ctx = element.getContext("2d"); if (!ctx) return;
    const values = new Float32Array(analyser?.fftSize ?? 1024);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const draw = () => {
      const width = element.clientWidth, height = element.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (element.width !== Math.round(width * dpr) || element.height !== Math.round(height * dpr)) { element.width = Math.round(width * dpr); element.height = Math.round(height * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, width, height);
      if (analyser && playing) analyser.getFloatTimeDomainData(values); else values.fill(0);
      ctx.strokeStyle = getComputedStyle(element).color; ctx.lineWidth = 1.5; ctx.beginPath();
      for (let i = 0; i < values.length; i++) { const x = i / (values.length - 1) * width, y = height / 2 + values[i] * height * 0.45; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.stroke();
      if (playing && !reduced.matches) frame = requestAnimationFrame(draw);
    };
    const resize = new ResizeObserver(() => { cancelAnimationFrame(frame); draw(); }); resize.observe(element); draw();
    const preference = () => { cancelAnimationFrame(frame); draw(); }; reduced.addEventListener("change", preference);
    return () => { cancelAnimationFrame(frame); resize.disconnect(); reduced.removeEventListener("change", preference); };
  }, [analyser, playing]);
  return <canvas ref={canvas} aria-label={playing ? "Live waveform of the playing sample" : "Playback waveform"} role="img" className="h-14 w-full text-accent" />;
}
