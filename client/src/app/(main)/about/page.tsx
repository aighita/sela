import type { Metadata } from "next";
import { AboutPage } from "@/components/AboutPage";

export const metadata: Metadata = {
  title: "About · Sela",
  description: "Sela is a place to discover samples and loops by sound, built for producers, musicians, DJs, and curious listeners.",
};

export default function About() {
  return <AboutPage />;
}
