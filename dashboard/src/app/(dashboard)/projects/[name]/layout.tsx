"use client";

import { useParams } from "next/navigation";
import { Breadcrumb } from "@/components/nav/breadcrumb";
import { ProjectTabBar } from "@/components/nav/project-tab-bar";
import { panel } from "@/components/project-list";
import { useAccess } from "@/lib/use-access";

export default function ProjectDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const params = useParams();
  const name = params.name as string;
  const { access, can } = useAccess({ project: name });
  const isAppDetail = Boolean(params.appName);

  if (access && !can("project:read")) {
    return (
      <p role="alert" className={`px-5 py-4 text-sm ${panel}`}>
        Ce projet est introuvable, ou vous n’en êtes pas membre.
      </p>
    );
  }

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
