"use client";

import { useParams } from "next/navigation";
import { LogPanel } from "@/components/log-panel";

export default function ProjectAppLogsPage() {
  const params = useParams();
  const appName = params.appName as string;

  return <LogPanel appName={appName} />;
}
