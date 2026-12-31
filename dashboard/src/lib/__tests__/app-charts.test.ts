import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/apps/[name]/charts/route";
import { chartNote, chartsMessage, formatAxis, formatValue, toCurves, valueTicks, type AppCharts } from "@/lib/app-charts";
import { getAppChartsViaControlPlane } from "@/lib/control-plane-client";
import { requireIdentity } from "@/lib/require-identity";

vi.mock("@/lib/require-identity");
vi.mock("@/lib/control-plane-client");

const plain = (text: string) => text.replace(/\s/g, " ");

describe("values", () => {
  it("keeps three useful digits and says the unit", () => {
    expect(formatValue(0.012345, "s", "p95")).toBe("0,0123 s");
    expect(formatValue(12.3456, null, "rate")).toBe("12,3 /s");
    expect(formatValue(12.3456, "Mo", "rate")).toBe("12,3 Mo/s");
    expect(plain(formatValue(1234567, "tâches", "value"))).toBe("1 234 567 tâches");
    expect(formatValue(0, null, "value")).toBe("0");
    // The axis has little room: its unit is written in the caption.
    expect([0.05, 850, 1500, 2_000_000].map((value) => plain(formatAxis(value)))).toEqual(["0,05", "850", "1,5 k", "2 M"]);
  });

  it("chooses round steps, for tiny values and below zero too", () => {
    expect(valueTicks(0, 0.043)).toEqual([0, 0.02, 0.04, 0.06]);
    expect(valueTicks(0, 7)).toEqual([0, 2, 4, 6, 8]);
    expect(valueTicks(-3, 7)).toEqual([-4, -2, 0, 2, 4, 6, 8]);
    expect(valueTicks(0, 0)).toEqual([0, 1]);
  });
});

describe("curves", () => {
  it("leaves out what was not measured", () => {
    const [curve, empty] = toCurves([
      { label: "200", values: [[1, "NaN"], [2, "4"], [3, "+Inf"]] },
      { label: "500", values: [[1, "NaN"]] },
    ]);
    expect(curve).toEqual({ label: "200", points: [{ time: 2, value: 4 }] });
    expect(empty).toBeUndefined();
  });

  it("explains what is drawn", () => {
    const chart = { title: "x", show: "p95", unit: "s", by: null, above: 2, series: [], hidden: 0 } as const;
    expect(chartNote({ ...chart, series: [] })).toBe("Unité : s. 95 % des requêtes sont plus rapides. Alerte au-dessus de 2 s.");
    expect(chartNote({ ...chart, show: "rate", above: null, unit: null })).toBe("Unité : par seconde.");
    expect(chartNote({ ...chart, show: "value", unit: null, above: null, hidden: 3, series: [] })).toBe(
      "Les courbes les plus hautes ; 3 autres ne sont pas affichées."
    );
  });

  it("says why there is nothing to see", () => {
    const answer = (state: AppCharts["state"], error: string | null = null) =>
      chartsMessage({ name: "api", range: "1h", state, error, public: false, charts: [] });
    expect(answer("ok")).toBeNull();
    expect(answer("none")).toContain("contrat");
    expect(answer("waiting")).toContain("déploiement");
    expect(answer("unreadable", "connection refused")).toContain("connection refused");
    expect(answer("unavailable", "http://10.0.0.1:9090 timed out")).not.toContain("10.0.0.1");
  });
});

describe("route", () => {
  const call = (query = "") =>
    GET(new NextRequest(`http://localhost/${query}`), { params: Promise.resolve({ name: "api" }) });

  beforeEach(() => {
    vi.mocked(requireIdentity).mockResolvedValue({ authenticated: true, roles: ["viewer"] } as never);
  });

  it("asks for the chosen period", async () => {
    vi.mocked(getAppChartsViaControlPlane).mockResolvedValue({ charts: [] } as never);
    expect((await call("?range=7d")).status).toBe(200);
    expect(getAppChartsViaControlPlane).toHaveBeenCalledWith("api", "7d");
  });

  it("hides an app of someone else, and needs a session", async () => {
    vi.mocked(getAppChartsViaControlPlane).mockRejectedValue(
      new Error('control-plane request failed with HTTP 404: {"error":"not found"}')
    );
    expect((await call()).status).toBe(404);
    vi.mocked(requireIdentity).mockResolvedValue({ authenticated: false, roles: [] } as never);
    expect((await call()).status).toBe(401);
  });
});
