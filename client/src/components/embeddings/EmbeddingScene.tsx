"use client";

import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { GizmoHelper, GizmoViewport, Html, Instance, Instances, MapControls, OrbitControls, OrthographicCamera, useCursor } from "@react-three/drei";
import type { PositionMesh } from "@react-three/drei";
import { useReducedMotion } from "motion/react";
import { NoToneMapping } from "three";
import type { EmbeddingPoint, ProjectedPoint } from "@/lib/embedding-projection";

export const POINT_COLORS = {
  Drums: "#c36532", Bass: "#8260bb", Keys: "#288b83", Textures: "#4877c7", Tracks: "#55764c", Samples: "#b08331",
};

function ResponsiveCamera({ mode }: { mode: "2d" | "3d" }) {
  const size = useThree(state => state.size);
  return mode === "2d" ? <OrthographicCamera makeDefault position={[0, 0, 20]} near={0.01} far={100} zoom={Math.min(size.width, size.height) / 16} /> : null;
}

function Dot({ point, mode, color, scale, order, reducedMotion, onHover, onSelect }: {
  point: ProjectedPoint; mode: "2d" | "3d"; color: string; scale: number; order: number;
  reducedMotion: boolean; onHover: (id: string | null) => void; onSelect: (id: string) => void;
}) {
  const mesh = useRef<PositionMesh>(null);
  const elapsed = useRef(-(order % 25) * 0.012);
  const invalidate = useThree(state => state.invalidate);
  useFrame((_, delta) => {
    if (!mesh.current) return;
    elapsed.current += Math.min(delta, 0.05);
    const progress = reducedMotion ? 1 : Math.max(0, Math.min(1, elapsed.current / 0.18));
    mesh.current.scale.setScalar(scale * (1 - (1 - progress) ** 3));
    mesh.current.updateMatrixWorld();
    if (progress < 1) invalidate();
  });
  return <Instance ref={mesh} scale={0} position={[point.position[0], point.position[1], mode === "3d" ? point.position[2] : 0]} color={color}
    onPointerOver={event => { event.stopPropagation(); onHover(point.id); }} onPointerOut={() => onHover(null)}
    onClick={event => { event.stopPropagation(); if (event.delta < 5) onSelect(point.id); }} />;
}

function Cloud({ rows, points, mode, selectedId, onSelect }: {
  rows: EmbeddingPoint[]; points: ProjectedPoint[]; mode: "2d" | "3d";
  selectedId: string | null; onSelect: (id: string | null) => void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const reducedMotion = useReducedMotion();
  useCursor(hoveredId !== null);
  const metadata = useMemo(() => new Map(rows.map(row => [row.id, row])), [rows]);
  const hovered = points.find(point => point.id === hoveredId);
  const capacity = Math.max(2048, 2 ** Math.ceil(Math.log2(Math.max(1, points.length))));
  return <>
    <Instances key={capacity} limit={capacity} range={points.length} frustumCulled={false}>
      <sphereGeometry args={[0.065, 12, 8]} />
      <meshBasicMaterial toneMapped={false} />
      {points.map((point, index) => <Dot key={point.id} point={point} mode={mode} order={index} reducedMotion={!!reducedMotion}
        color={point.id === selectedId ? "#1f3020" : POINT_COLORS[metadata.get(point.id)?.category ?? "Samples"]}
        scale={point.id === selectedId ? 2 : point.id === hoveredId ? 1.6 : 1}
        onHover={setHoveredId} onSelect={onSelect} />)}
    </Instances>
    {hovered && <Html position={[hovered.position[0], hovered.position[1] + 0.16, mode === "3d" ? hovered.position[2] : 0]} center zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
      <div className="max-w-56 truncate whitespace-nowrap rounded-lg border border-border bg-white/95 px-3 py-2 text-xs text-foreground shadow-sm">{metadata.get(hovered.id)?.name}</div>
    </Html>}
  </>;
}

export default function EmbeddingScene({ rows, points, mode, selectedId, onSelect }: {
  rows: EmbeddingPoint[]; points: ProjectedPoint[]; mode: "2d" | "3d";
  selectedId: string | null; onSelect: (id: string | null) => void;
}) {
  return <Canvas role="img" aria-label={`${mode === "2d" ? "Two" : "Three"}-dimensional projection of audio embeddings. Select a point to inspect a sample.`} orthographic={mode === "2d"} frameloop="demand" dpr={[1, 2]} flat
    camera={mode === "2d" ? { position: [0, 0, 20], zoom: 40, near: 0.01, far: 100 } : { position: [10, 8, 17], fov: 42, near: 0.05, far: 200 }}
    gl={{ antialias: true, alpha: false, powerPreference: "low-power", toneMapping: NoToneMapping }}
    onPointerMissed={() => onSelect(null)}
    fallback={<div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted">WebGL is unavailable. Enable hardware acceleration or try another browser.</div>}>
    <color attach="background" args={["#fafbf9"]} />
    <ResponsiveCamera mode={mode} />
    <gridHelper args={[16, 16, "#d6dfd3", "#e9ede6"]} position={mode === "2d" ? [0, 0, -0.2] : [0, -6.5, 0]} rotation={mode === "2d" ? [Math.PI / 2, 0, 0] : [0, 0, 0]} />
    <Cloud rows={rows} points={points} mode={mode} selectedId={selectedId} onSelect={onSelect} />
    {mode === "2d" ? <MapControls makeDefault enableRotate={false} minZoom={5} maxZoom={800} /> : <OrbitControls makeDefault minDistance={2} maxDistance={80} />}
    {mode === "3d" && <GizmoHelper alignment="bottom-left" margin={[64, 64]}><GizmoViewport axisColors={["#788b74", "#7c96a4", "#9989ac"]} labels={["PC1", "PC2", "PC3"]} labelColor="#ffffff" /></GizmoHelper>}
  </Canvas>;
}
