import CrystalizedBall from "@/components/CrystalizedBall";

export default function CrystalizedBallPage() {
  return (
    <div style={{ width: '100%', height: '700px', position: 'relative' }}>
        <CrystalizedBall
            preset="frost"
            color="#5b7ef2"
            size={0.7}
            crackle={0.85}
            fill={0.5}
            interactive
            hoverStrength={0.7}
            strands={6}
            flares={0.65}
            glow={0.2}
            sparks={0.6}
            particleCount={150000}
            motion="drift"
            particleShape="round"
            depth={0.9}
            sway={0.5}
            twinkle={0.5}
            haze={0.7}
            dustSpeed={1}
            speed={0.5}
            intro
            paused={false}
            electricalBorder={false}
        />
    </div>
  );
}
