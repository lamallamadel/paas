"use client";

import { useParams } from "next/navigation";
import { AppSettingsView } from "@/components/app-settings-view";

export default function AppSettingsPage() {
  const params = useParams();
  return <AppSettingsView appName={params.name as string} />;
}
