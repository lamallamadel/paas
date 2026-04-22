"use client";

import { useParams } from "next/navigation";
import { TopologyGraph } from "@/components/topology-graph";

export default function ProjectTopologyPage() {
  const params = useParams();
  const name = params.name as string;

  return <TopologyGraph projectName={name} />;
}
