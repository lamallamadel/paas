import { getAppInfo } from "@/lib/paas-cli";
import { notFound } from "next/navigation";
import { AppOverview } from "@/components/app-overview";

export const dynamic = "force-dynamic";

export default async function AppDetailPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  try {
    const app = getAppInfo(name);
    return <AppOverview initialApp={app} />;
  } catch {
    notFound();
  }
}
