"use client";

import { useParams } from "next/navigation";
import { ServiceDetailView } from "@/components/service-detail-view";

export default function ProjectServiceDetailPage() {
  const params = useParams();
  return (
    <ServiceDetailView
      projectName={params.name as string}
      serviceType={params.service as string}
    />
  );
}
