"use client";

import { useParams } from "next/navigation";
import { Breadcrumb } from "@/components/nav/breadcrumb";
import { AppTabBar } from "@/components/nav/app-tab-bar";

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
      <AppTabBar appName={appName} projectName={projectName} />
      {children}
    </div>
  );
}
