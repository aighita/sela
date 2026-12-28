import type { Metadata } from "next";
import { LibraryPage } from "@/components/library/LibraryPage";

export const metadata: Metadata = { title: "My Library · Sela" };
export default function Library() { return <LibraryPage />; }
