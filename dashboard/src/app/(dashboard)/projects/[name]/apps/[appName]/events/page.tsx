"use client";

import { useParams } from "next/navigation";
import { EventsView } from "@/components/events-view";

export default function ProjectAppEventsPage() {
  const params = useParams();
  return <EventsView url={`/api/apps/${params.appName}/events`} />;
}
