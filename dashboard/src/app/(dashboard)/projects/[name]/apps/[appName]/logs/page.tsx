"use client";

import { useParams } from "next/navigation";
import { LogViewer } from "@/components/log-viewer";

export default function ProjectAppLogsPage() {
  const params = useParams();
  const appName = params.appName as string;

  return <LogViewer appName={appName} />;
}
