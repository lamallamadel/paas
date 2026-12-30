"use client";

import { useParams } from "next/navigation";
import { EventsView } from "@/components/events-view";

export default function ProjectEventsPage() {
  return <EventsView url={`/api/projects/${useParams().name}/events`} />;
}
