"use client";

import { useParams } from "next/navigation";
import { MembersView } from "@/components/members-view";

export default function ProjectMembersPage() {
  const params = useParams();
  return <MembersView projectName={params.name as string} />;
}
