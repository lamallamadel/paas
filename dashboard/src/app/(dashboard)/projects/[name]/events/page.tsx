"use client";

import { useParams } from "next/navigation";
import { EventList } from "@/components/event-list";

export default function ProjectEventsPage() {
  const params = useParams();
  return <EventList url={`/api/projects/${params.name}/events`} />;
}
