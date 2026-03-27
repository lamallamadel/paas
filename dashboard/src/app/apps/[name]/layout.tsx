"use client";

import { useParams } from "next/navigation";
import { Breadcrumb } from "@/components/nav/breadcrumb";
import { AppTabBar } from "@/components/nav/app-tab-bar";

export default function AppDetailLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const params = useParams();
  const name = params.name as string;

  return (
    <div>
      <Breadcrumb
        segments={[
          { label: "Apps", href: "/apps" },
          { label: name },
        ]}
      />
      <AppTabBar appName={name} />
      {children}
    </div>
  );
}
