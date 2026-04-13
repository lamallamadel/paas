"use client";

import { useParams } from "next/navigation";
import { ObservabilityView } from "@/components/observability-view";

export default function ProjectAppObservabilityPage() {
  const params = useParams();
  return <ObservabilityView appName={params.appName as string} />;
}
