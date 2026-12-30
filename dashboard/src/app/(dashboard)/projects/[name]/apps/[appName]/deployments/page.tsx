"use client";

import { useParams } from "next/navigation";
import { DeploymentsView } from "@/components/deployments-view";

export default function ProjectAppDeploymentsPage() {
  const params = useParams();
  const appName = params.appName as string;

  return <DeploymentsView projectName={params.name as string} appName={appName} />;
}
