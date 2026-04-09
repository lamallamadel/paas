"use client";

import { useParams } from "next/navigation";
import { DiffView } from "@/components/diff-view";

export default function DiffPage() {
  const params = useParams();
  return <DiffView appName={params.name as string} />;
}
