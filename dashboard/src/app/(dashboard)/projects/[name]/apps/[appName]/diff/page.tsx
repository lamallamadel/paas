"use client";

import { useParams } from "next/navigation";
import { DiffView } from "@/components/diff-view";

export default function ProjectAppDiffPage() {
  const params = useParams();
  return <DiffView url={`/api/apps/${params.appName}/diff`} />;
}
