import { describe, expect, it } from "vitest";

import {
  axisTicks,
  buildMessage,
  canStartDeploy,
  doctorText,
  formatQuantity,
  logQuery,
  parseQuantity,
  podPattern,
  recentFirst,
  splitAtGaps,
} from "@/lib/diagnostics";
import type { AppBuildStatusPayload } from "@/lib/types";

const Mi = 1024 * 1024;

describe("podPattern", () => {
  // Loki and Prometheus anchor the expression on both sides.
  const matches = (app: string, pod: string) => new RegExp(`^(?:${podPattern(app)})$`).test(pod);

  it("matches the pods of the app and not those of a longer name", () => {
    expect(matches("api", "api-7c9f8d6b5-x2k4p")).toBe(true);
    expect(matches("api", "api-gateway-7c9f8d6b5-x2k4p")).toBe(false);
    expect(matches("api", "apiary-7c9f8d6b5-x2k4p")).toBe(false);
  });
});

describe("logQuery", () => {
  const base = `{namespace="project-acme",pod=~"${podPattern("api")}"}`;

  it("searches the text as typed", () => {
    expect(logQuery("project-acme", "api")).toBe(base);
    expect(logQuery("project-acme", "api", { filter: "GET /v1.2?x=1" })).toBe(`${base} |= "GET /v1.2?x=1"`);
  });

  it("keeps quotes and backslashes inside the string", () => {
    expect(logQuery("project-acme", "api", { filter: 'a" | json | b="\\' })).toBe(
      `${base} |= "a\\" | json | b=\\"\\\\"`
    );
  });

  it("filters levels on plain text too, and ignores unknown ones", () => {
    expect(logQuery("project-acme", "api", { level: "error" })).toContain('|~ "(?i)');
    expect(logQuery("project-acme", "api", { level: 'x"} | y' })).toBe(base);
  });
});

describe("quantities", () => {
  it("reads and writes Kubernetes units", () => {
    expect(parseQuantity("cpu", "250m")).toBe(0.25);
    expect(parseQuantity("cpu", "2")).toBe(2);
    expect(parseQuantity("memory", "512Mi")).toBe(512 * Mi);
    expect(parseQuantity("memory", "1Gi")).toBe(1024 * Mi);
    expect(parseQuantity("memory", undefined)).toBeNull();
    expect(formatQuantity("cpu", 0.25)).toBe("250m");
    expect(formatQuantity("cpu", 1.5)).toBe("1,5");
    expect(formatQuantity("memory", 312.4 * Mi)).toBe("312 Mi");
    expect(formatQuantity("memory", 1536 * Mi)).toBe("1,5 Gi");
  });

  it("gives round ticks that cover the highest value", () => {
    expect(axisTicks("cpu", 0.43).map((v) => formatQuantity("cpu", v))).toEqual(["0", "200m", "400m", "600m"]);
    expect(axisTicks("memory", 312 * Mi).map((v) => formatQuantity("memory", v))).toEqual([
      "0", "100 Mi", "200 Mi", "300 Mi", "400 Mi",
    ]);
    expect(axisTicks("memory", 1100 * Mi).map((v) => formatQuantity("memory", v))).toEqual([
      "0", "512 Mi", "1 Gi", "1,5 Gi",
    ]);
    expect(axisTicks("cpu", 0).length).toBeGreaterThan(1);
  });
});

describe("splitAtGaps", () => {
  it("does not draw a line over missing samples", () => {
    const points = [0, 30, 60, 600, 630].map((time) => ({ time, value: 1 }));
    expect(splitAtGaps(points).map((part) => part.length)).toEqual([3, 2]);
    expect(splitAtGaps([])).toEqual([]);
  });
});

describe("delivery", () => {
  const git = { buildRequired: true, sourceType: "git", repoConfigured: true, deployable: false } as const;

  it("lets a git app start its first build", () => {
    expect(canStartDeploy({ ...git, status: "not_started" })).toBe(true);
    expect(canStartDeploy({ ...git, status: "running" })).toBe(false);
    expect(canStartDeploy({ ...git, status: "not_started", repoConfigured: false })).toBe(false);
  });

  it("refuses an app without a usable image", () => {
    const image: AppBuildStatusPayload = { buildRequired: false, sourceType: "image", status: "not_applicable" };
    expect(canStartDeploy({ ...image, deployable: false })).toBe(false);
    expect(canStartDeploy({ ...image, deployable: true })).toBe(true);
  });

  it("does not block when the build state is not known", () => {
    expect(canStartDeploy(null)).toBe(true);
  });

  it("explains each state", () => {
    expect(buildMessage({ ...git, status: "not_started" })).toMatch(/premier déploiement/);
    expect(buildMessage({ ...git, status: "failed" })).toMatch(/échoué/);
    expect(buildMessage(null)).toBeNull();
  });
});

describe("recentFirst", () => {
  it("puts the newest event first and undated ones last", () => {
    const events = [{ lastTimestamp: null }, { lastTimestamp: "2026-01-01T00:00:00Z" }, { lastTimestamp: "2026-01-02T00:00:00Z" }];
    expect(recentFirst(events).map((event) => event.lastTimestamp?.slice(9, 10))).toEqual(["2", "1", undefined]);
  });
});

describe("doctorText", () => {
  it("translates known checks and keeps the details of errors", () => {
    expect(doctorText({ name: "Contract validation", status: "ok", message: "Contract is valid" })).toEqual({
      label: "Contrat", message: "Le contrat est valide",
    });
    expect(doctorText({ name: "Live resources", status: "ok", message: "2 deployment(s), 3 pod(s)" }).message).toBe(
      "Déploiements : 2, pods : 3"
    );
    expect(doctorText({ name: "Contract validation", status: "error", message: "image: required" }).message).toBe(
      "image: required"
    );
    expect(doctorText({ name: "New check", status: "ok", message: "fine" })).toEqual({
      label: "New check", message: "fine",
    });
  });
});
