"use client";

import { useParams } from "next/navigation";
import { DeploymentsView } from "@/components/deployments-view";

export default function ProjectAppDeploymentsPage() {
  const params = useParams();
  return <DeploymentsView projectName={params.name as string} appName={params.appName as string} />;
}
