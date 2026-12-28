import type { Metadata } from "next";
import { ProfilePage } from "@/components/profile/ProfilePage";

export const metadata: Metadata = { title: "Your profile · Sela" };
export default function Profile() { return <ProfilePage />; }
