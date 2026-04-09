"use client";

import { useParams } from "next/navigation";
import { ManifestsView } from "@/components/manifests-view";

export default function ProjectAppManifestsPage() {
  const params = useParams();
  return <ManifestsView appName={params.appName as string} />;
}
