"use client";

import { useParams } from "next/navigation";
import { DiffView } from "@/components/diff-view";

export default function ProjectDiffPage() {
  const params = useParams();
  return <DiffView url={`/api/projects/${params.name}/diff`} />;
}
