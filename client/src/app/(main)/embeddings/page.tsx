import type { Metadata } from "next";
import { EmbeddingsPage } from "@/components/embeddings/EmbeddingsPage";

export const metadata: Metadata = {
  title: "Embedding space · Sela",
  description: "Explore a 2D or 3D PCA projection of Sela's analyzed audio embeddings.",
};

export default function Embeddings() { return <EmbeddingsPage />; }
