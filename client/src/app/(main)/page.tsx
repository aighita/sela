import type { Metadata } from "next";
import ExplorationPage from "@/components/exploration/ExplorationPage";

export const metadata: Metadata = {
  title: "Explore sounds · Sela",
  description: "Discover samples and loops, save your favorites, and find similar sounds.",
};

export default function Home() {
  return <ExplorationPage />;
}
