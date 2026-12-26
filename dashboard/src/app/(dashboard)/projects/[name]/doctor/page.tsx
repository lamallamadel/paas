"use client";

import { useParams } from "next/navigation";
import { DoctorView } from "@/components/doctor-view";

export default function ProjectDoctorPage() {
  const params = useParams();
  return <DoctorView url={`/api/projects/${params.name}/doctor`} />;
}
