import type { Metadata } from "next";
import { LerpPage } from "@/components/embeddings/LerpPage";

export const metadata: Metadata = {
  title: "Sound path · Sela",
  description: "Choose two sounds and explore the catalog along a path between their audio embeddings.",
};

export default function Lerp() { return <LerpPage />; }
