"use client";

import { useParams } from "next/navigation";
import { ProjectSettingsView } from "@/components/project-settings-view";

export default function ProjectSettingsPage() {
  const params = useParams();
  return <ProjectSettingsView projectName={params.name as string} />;
}
