import { describe, expect, it } from "vitest";

import { describeIssue, operationLabel, sortByUrgency, summarizeProjects } from "@/lib/home-summary";
import type { AppStatus, ProjectInfo } from "@/lib/types";

function project(name: string, status: AppStatus, warnings: string[] = []) {
  return { name, status, warnings } as ProjectInfo;
}

describe("summarizeProjects", () => {
  it("says everything works only when every project is running", () => {
    expect(summarizeProjects([project("a", "running")], 1)).toEqual({ tone: "ok", title: "Tout fonctionne" });
  });

  it("counts projects in error or pending", () => {
    expect(summarizeProjects([project("a", "error"), project("b", "running")], 2).title).toBe(
      "1 projet demande votre attention"
    );
    expect(summarizeProjects([project("a", "error"), project("b", "pending")], 2).title).toBe(
      "2 projets demandent votre attention"
    );
  });

  it("never reports unknown projects as healthy", () => {
    expect(summarizeProjects([project("a", "unknown"), project("b", "unknown")], 2)).toEqual({
      tone: "unknown",
      title: "État des projets inconnu",
    });
    expect(summarizeProjects([project("a", "unknown"), project("b", "running")], 2)).toEqual({
      tone: "unknown",
      title: "1 projet dans un état inconnu",
    });
  });

  it("does not conclude before every project is loaded", () => {
    expect(summarizeProjects([project("a", "running")], 3).title).toBe("Vérification des projets…");
    expect(summarizeProjects([project("a", "error")], 3).tone).toBe("attention");
  });

  it("handles an empty platform", () => {
    expect(summarizeProjects([], 0).title).toBe("Aucun projet pour le moment");
  });
});

describe("sortByUrgency", () => {
  it("puts problems first, then sorts by name", () => {
    const sorted = sortByUrgency([
      project("d", "running"),
      project("c", "running"),
      project("b", "unknown"),
      project("a", "pending"),
      project("z", "error"),
    ]);
    expect(sorted.map((p) => p.name)).toEqual(["z", "a", "b", "c", "d"]);
  });
});

describe("describeIssue", () => {
  it("shows the first line of the first warning", () => {
    expect(describeIssue(project("a", "error", ["web: CrashLoopBackOff\ntrace", "other"]))).toBe(
      "web: CrashLoopBackOff"
    );
  });

  it("replaces raw kubectl logs with a readable message", () => {
    const log = 'E1226 17:10:51.576184   17182 memcache.go:265] "Unhandled Error"';
    expect(describeIssue(project("a", "unknown", [log]))).toBe("Le cluster ne répond pas");
  });

  it("falls back to the status, and stays silent when all is well", () => {
    expect(describeIssue(project("a", "pending"))).toBe("Démarrage incomplet");
    expect(describeIssue(project("a", "running"))).toBeNull();
  });
});

describe("operationLabel", () => {
  it("names known operations and keeps the target", () => {
    expect(operationLabel("app.deploy", { name: "web" })).toBe("Déploiement · web");
    expect(operationLabel("something.new", { name: "web" })).toBe("something.new · web");
    expect(operationLabel("project.create")).toBe("Création de projet");
  });
});
