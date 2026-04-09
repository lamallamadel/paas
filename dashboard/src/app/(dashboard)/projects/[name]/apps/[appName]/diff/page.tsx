"use client";

import { useParams } from "next/navigation";
import { DiffView } from "@/components/diff-view";

export default function ProjectAppDiffPage() {
  const params = useParams();
  return <DiffView appName={params.appName as string} />;
}
