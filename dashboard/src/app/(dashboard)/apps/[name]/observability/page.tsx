"use client";

import { useParams } from "next/navigation";
import { ObservabilityView } from "@/components/observability-view";

export default function AppObservabilityPage() {
  const params = useParams();
  return <ObservabilityView appName={params.name as string} />;
}
