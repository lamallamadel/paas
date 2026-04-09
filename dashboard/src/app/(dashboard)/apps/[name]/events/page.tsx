"use client";

import { useParams } from "next/navigation";
import { EventsView } from "@/components/events-view";

export default function EventsPage() {
  const params = useParams();
  return <EventsView appName={params.name as string} />;
}
