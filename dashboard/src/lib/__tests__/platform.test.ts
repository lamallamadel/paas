import { describe, expect, it } from "vitest";
import { duration, isStalled, operationDetails, operationHref } from "../operations";
import { PLATFORM_MODULES, describeBackup, restartableDeployments, summarizePlatform, type PlatformPod } from "../platform";

const pod = (changes: Partial<PlatformPod>): PlatformPod => ({
  name: "redis-1",
  namespace: "platform-shared",
  deployment: "redis",
  phase: "Running",
  node: "worker-1",
  readyContainers: 1,
  totalContainers: 1,
  restartCount: 0,
  waitingReason: null,
  ...changes,
});

describe("platform summary", () => {
  it("never says that everything works when a state is unknown", () => {
    expect(summarizePlatform(["ok", "unknown", "ok"])).toEqual({ tone: "unknown", title: "1 composant dans un état inconnu" });
    expect(summarizePlatform(["unknown", "unknown"])).toEqual({ tone: "unknown", title: "État de la plateforme inconnu" });
  });

  it("puts problems before unknown states", () => {
    expect(summarizePlatform(["error", "unknown", "warn"])).toEqual({
      tone: "attention",
      title: "2 composants demandent votre attention",
    });
  });

  it("says when everything works", () => {
    expect(summarizePlatform(["ok", "ok"])).toEqual({ tone: "ok", title: "Tout fonctionne" });
  });
});

describe("backups", () => {
  const backup = { name: "acme-postgres-backup", namespace: "project-acme" };

  it("say which database is saved, and when", () => {
    const recent = describeBackup({ ...backup, lastSuccess: "2026-12-29T02:10:00Z", state: "ok" });
    expect(recent).toMatchObject({ database: "Projet acme", tone: "ok" });
    expect(recent.label).toMatch(/^Dernière : 29 déc\./);
    expect(describeBackup({ ...backup, namespace: "platform-shared", lastSuccess: null, state: "waiting" })).toEqual({
      database: "Plateforme",
      tone: "unknown",
      label: "Première sauvegarde cette nuit",
    });
  });

  it("name the app when its files are saved", () => {
    const files = { ...backup, name: "api-files-backup", app: "api", lastSuccess: null, state: "waiting" as const };
    expect(describeBackup(files).database).toBe("Projet acme · fichiers de api");
  });

  it("are a problem when they are old or have never worked", () => {
    expect(describeBackup({ ...backup, lastSuccess: null, state: "late" })).toMatchObject({
      tone: "error",
      label: "Aucune sauvegarde réussie",
    });
    expect(describeBackup({ ...backup, lastSuccess: "2026-12-20T02:10:00Z", state: "late" })).toMatchObject({ tone: "error" });
  });
});

describe("platform components", () => {
  it("each have an API route", async () => {
    const { existsSync } = await import("node:fs");
    for (const { name } of PLATFORM_MODULES) {
      expect(existsSync(`src/app/api/platform/${name}/route.ts`), name).toBe(true);
    }
  });
});

describe("restartable deployments", () => {
  it("lists each deployment once and leaves out what the platform refuses", () => {
    const pods = [
      pod({}),
      pod({ name: "redis-2" }),
      pod({ name: "traefik-1", namespace: "kube-system", deployment: "traefik" }),
      pod({ name: "promtail-1", namespace: "platform-observability", deployment: null }),
    ];
    expect(restartableDeployments(pods)).toEqual([{ name: "redis", namespace: "platform-shared" }]);
  });
});

describe("operations", () => {
  const base = { operationId: "op_1", type: "app.deploy", status: "failed" };

  it("explains a failure from the end of the output when there is no error", () => {
    expect(operationDetails({ ...base, result: { output: "a\nb\nc\nimage not found" } })).toContain("image not found");
    expect(operationDetails({ ...base, status: "succeeded", error: null })).toBeNull();
  });

  it("links to what still exists", () => {
    expect(operationHref({ ...base, type: "project.deploy", target: { name: "acme" } })).toBe("/projects/acme");
    expect(operationHref({ ...base, type: "platform.restart", target: { name: "redis" } })).toBe("/infrastructure");
    expect(operationHref({ ...base, type: "project.delete", status: "succeeded", target: { name: "acme" } })).toBeNull();
    expect(operationHref({ ...base, type: "project.create", target: { name: "acme" } })).toBeNull();
    expect(operationHref({ ...base, target: { name: "api" } })).toBeNull();
  });

  it("formats how long an operation took", () => {
    const at = (time: string) => `2026-12-26T${time}Z`;
    expect(duration(at("10:00:00"), at("10:00:42"))).toBe("42 s");
    expect(duration(at("10:00:00"), at("10:03:05"))).toBe("3 min 5 s");
    expect(duration(at("10:00:00"), at("12:07:00"))).toBe("2 h 7 min");
    expect(duration(undefined, at("10:00:00"))).toBeNull();
  });

  it("notices operations that nobody runs", () => {
    const now = Date.parse("2026-12-26T10:10:00Z");
    const waiting = { ...base, status: "accepted", createdAt: "2026-12-26T10:00:00Z" };
    expect(isStalled(waiting, now)).toBe(true);
    expect(isStalled({ ...waiting, createdAt: "2026-12-26T10:08:00Z" }, now)).toBe(false);
    expect(isStalled({ ...waiting, status: "running" }, now)).toBe(false);
  });
});
