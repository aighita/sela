import type { Metadata } from "next";
import { HumPage } from "@/components/hum/HumPage";

export const metadata: Metadata = { title: "Hum a sound · Sela", description: "Hum or play a sound to discover similar audio samples." };
export default function Hum() { return <HumPage />; }
