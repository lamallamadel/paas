"use client";

import { useParams } from "next/navigation";
import { DeploymentsView } from "@/components/deployments-view";

export default function DeploymentsPage() {
  const params = useParams();
  const name = params.name as string;

  return <DeploymentsView appName={name} />;
}
