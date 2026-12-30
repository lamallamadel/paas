"use client";

import { useParams } from "next/navigation";
import { Breadcrumb } from "@/components/nav/breadcrumb";
import { TabBar } from "@/components/nav/tab-bar";
import { appTabs } from "@/lib/navigation";

export default function ProjectAppDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const params = useParams();
  const projectName = params.name as string;
  const appName = params.appName as string;

  return (
    <div>
      <Breadcrumb
        segments={[
          { label: "Projets", href: "/projects" },
          { label: projectName, href: `/projects/${projectName}` },
          { label: "Applications", href: `/projects/${projectName}/apps` },
          { label: appName },
        ]}
      />
      <TabBar base={`/projects/${projectName}/apps/${appName}`} tabs={appTabs} />
      {children}
    </div>
  );
}
