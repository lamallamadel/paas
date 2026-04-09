"use client";

import { useParams } from "next/navigation";
import { ManifestsView } from "@/components/manifests-view";

export default function ManifestsPage() {
  const params = useParams();
  return <ManifestsView appName={params.name as string} />;
}
