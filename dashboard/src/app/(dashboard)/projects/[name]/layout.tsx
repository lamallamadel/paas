"use client";

import { useParams } from "next/navigation";
import { Breadcrumb } from "@/components/nav/breadcrumb";
import { TabBar } from "@/components/nav/tab-bar";
import { projectTabs } from "@/lib/navigation";

export default function ProjectDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const params = useParams();
  const name = params.name as string;
  const isAppDetail = Boolean(params.appName);

  if (isAppDetail) {
    return <>{children}</>;
  }

  return (
    <div>
      <Breadcrumb
        segments={[
          { label: "Projets", href: "/projects" },
          { label: name },
        ]}
      />
      <TabBar base={`/projects/${name}`} tabs={projectTabs} />
      {children}
    </div>
  );
}
