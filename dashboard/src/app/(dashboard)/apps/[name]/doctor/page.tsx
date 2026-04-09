"use client";

import { useParams } from "next/navigation";
import { DoctorView } from "@/components/doctor-view";

export default function DoctorPage() {
  const params = useParams();
  return <DoctorView appName={params.name as string} />;
}
