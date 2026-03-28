"use client";

import { useParams } from "next/navigation";
import { LogViewer } from "@/components/log-viewer";

export default function LogsPage() {
  const params = useParams();
  const name = params.name as string;

  return <LogViewer appName={name} />;
}
