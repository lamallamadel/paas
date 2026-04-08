"use client";

import { useParams } from "next/navigation";
import { Breadcrumb } from "@/components/nav/breadcrumb";
import { ProjectTabBar } from "@/components/nav/project-tab-bar";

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
          { label: "Projects", href: "/projects" },
          { label: name },
        ]}
      />
      <ProjectTabBar projectName={name} />
      {children}
    </div>
  );
}
