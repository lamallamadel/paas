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
      {/* The sidebar shows the same links on large screens. */}
      <div className="lg:hidden">
        <Breadcrumb
          segments={[
            { label: "Projets", href: "/projects" },
            { label: name },
          ]}
        />
      </div>
      <ProjectTabBar projectName={name} />
      {children}
    </div>
  );
}
