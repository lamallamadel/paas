import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";

import { GET as manifests } from "@/app/api/apps/[name]/manifests/route";
import { GET as series } from "@/app/api/apps/[name]/metrics-series/route";
import { getAppManifestsViaControlPlane, getAppMetricsSeriesViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";

vi.mock("@/lib/require-identity");
vi.mock("@/lib/control-plane-client");

it.each([["manifests", manifests], ["metrics series", series]])("answers that the app is not found for its %s", async (_, GET) => {
  vi.mocked(requireIdentity).mockResolvedValue({ authenticated: true, roles: ["platform-admin"] } as never);
  const missing = new Error("control-plane request failed with HTTP 404");
  vi.mocked(getAppManifestsViaControlPlane).mockRejectedValue(missing);
  vi.mocked(getAppMetricsSeriesViaControlPlane).mockRejectedValue(missing);

  const response = await GET(new NextRequest("http://localhost"), { params: Promise.resolve({ name: "gone" }) });
  expect(response.status).toBe(404);
});
