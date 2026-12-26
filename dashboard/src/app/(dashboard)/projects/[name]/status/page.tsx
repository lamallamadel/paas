"use client";

import { useParams } from "next/navigation";
import { ProjectStatusView } from "@/components/project-status-view";

export default function ProjectStatusPage() {
  const params = useParams();
  return <ProjectStatusView name={params.name as string} />;
}
