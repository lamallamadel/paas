"use client";

import { useParams } from "next/navigation";
import { AppSettingsView } from "@/components/app-settings-view";

export default function ProjectAppSettingsPage() {
  const params = useParams();
  return <AppSettingsView appName={params.appName as string} projectName={params.name as string} />;
}
