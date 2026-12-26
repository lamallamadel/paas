"use client";

import { useParams } from "next/navigation";
import { EventList } from "@/components/event-list";

export default function ProjectAppEventsPage() {
  const params = useParams();
  return <EventList url={`/api/apps/${params.appName}/events`} />;
}
