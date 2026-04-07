import { getAppInfo } from "@/lib/paas-cli";
import { notFound } from "next/navigation";
import { AppOverview } from "@/components/app-overview";
import { isReadOnlyMode } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

export default async function ProjectAppDetailPage({
  params,
}: {
  params: Promise<{ name: string; appName: string }>;
}) {
  const { appName } = await params;
  try {
    const app = getAppInfo(appName);
    return <AppOverview initialApp={app} readOnly={isReadOnlyMode} />;
  } catch {
    notFound();
  }
}
