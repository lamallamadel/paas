"use client";

import { useParams } from "next/navigation";
import { DiffView } from "@/components/diff-view";

export default function ProjectDiffPage() {
  return <DiffView url={`/api/projects/${useParams().name}/diff`} />;
}
