"use client";

import { useParams } from "next/navigation";
import { DoctorView } from "@/components/doctor-view";

export default function ProjectAppDoctorPage() {
  const params = useParams();
  return <DoctorView url={`/api/apps/${params.appName}/doctor`} />;
}
