"use client";

import { useParams } from "next/navigation";
import { DoctorView } from "@/components/doctor-view";

export default function ProjectDoctorPage() {
  return <DoctorView url={`/api/projects/${useParams().name}/doctor`} />;
}
