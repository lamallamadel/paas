import { describe, expect, it } from "vitest";

import {
  appHealth,
  appState,
  describeIssue,
  healthMessage,
  operationLabel,
  projectState,
  readableWarning,
  serviceState,
  sortByUrgency,
  summarizeProjects,
} from "@/lib/project-health";
import type { AppInfo, AppStatus, LivePod, ProjectInfo } from "@/lib/types";

function project(name: string, status: AppStatus, warnings: string[] = []) {
  return { name, status, warnings } as ProjectInfo;
}

const offline = ["Live project status is not available"];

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
    expect(summarizeProjects([project("a", "unknown", offline), project("b", "unknown", offline)], 2)).toEqual({
      tone: "unknown",
      title: "État des projets inconnu",
    });
    expect(summarizeProjects([project("a", "unknown", offline), project("b", "running")], 2)).toEqual({
      tone: "unknown",
      title: "1 projet dans un état inconnu",
    });
  });

  it("treats a project that was never deployed as neither broken nor unknown", () => {
    expect(summarizeProjects([project("a", "unknown"), project("b", "running")], 2).title).toBe("Tout fonctionne");
    expect(summarizeProjects([project("a", "unknown")], 1).title).toBe("Aucun projet déployé");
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
      project("b", "unknown", offline),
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
    expect(describeIssue(project("a", "unknown", [`resources: ${log}`]))).toBe("Le cluster ne répond pas");
    expect(describeIssue(project("a", "unknown", offline))).toBe("Le cluster ne répond pas");
  });

  it("names the pod that is stuck", () => {
    const stuck = project("a", "pending");
    stuck.live = { deployments: [], services: [], ingresses: [], pvcs: [], pods: [
      { name: "web-1", phase: "Running", waitingReason: "CrashLoopBackOff" } as LivePod,
    ] };
    expect(describeIssue(stuck)).toBe("web-1 : CrashLoopBackOff");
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

describe("projectState", () => {
  it("separates never deployed from unknown", () => {
    expect(projectState(project("a", "unknown"))).toBe("idle");
    expect(projectState(project("a", "unknown", offline))).toBe("unknown");
    expect(projectState(project("a", "error"))).toBe("error");
  });
});

describe("appState", () => {
  function withDeployment(readyReplicas: number, replicas: number) {
    const value = project("a", "running");
    value.live = {
      deployments: [
        { name: "web", namespace: "a", replicas, readyReplicas, availableReplicas: 0, updatedReplicas: 0 },
      ],
      pods: [], services: [], ingresses: [], pvcs: [],
    };
    return value;
  }

  it("follows the replicas of the deployment with the same name", () => {
    expect(appState(withDeployment(2, 2), "web")).toEqual({ state: "running", replicas: "2/2" });
    expect(appState(withDeployment(1, 2), "web")).toEqual({ state: "pending", replicas: "1/2" });
    expect(appState(withDeployment(0, 2), "web")).toEqual({ state: "error", replicas: "0/2" });
    expect(appState(withDeployment(0, 0), "web")).toEqual({ state: "idle", replicas: "0/0" });
  });

  it("never claims that an app without a deployment is running", () => {
    expect(appState(withDeployment(1, 1), "worker")).toEqual({ state: "idle", replicas: null });
    expect(appState(project("a", "unknown", offline), "web")).toEqual({ state: "unknown", replicas: null });
  });
});

function pod(name: string, ready: boolean, waitingReason?: string) {
  return {
    name, phase: "Running", readyContainers: ready ? 1 : 0, totalContainers: 1, restartCount: 0, waitingReason,
  } as LivePod;
}

describe("appHealth", () => {
  function app(ready: number, replicas: number, pods: LivePod[] = [], warnings: string[] = []) {
    const deployments = replicas === 0 ? [] : [{ name: "web", replicas, readyReplicas: ready }];
    return { name: "web", status: "unknown", warnings, live: { deployments, pods } } as unknown as AppInfo;
  }

  it("follows the replicas", () => {
    expect(appHealth(app(2, 2))).toEqual({ state: "running", replicas: "2/2", issue: null });
    expect(appHealth(app(1, 2))).toEqual({ state: "pending", replicas: "1/2", issue: "Démarrage incomplet" });
  });

  it("names the pod that blocks the app", () => {
    expect(appHealth(app(0, 1, [pod("web-1", false, "CrashLoopBackOff")]))).toEqual({
      state: "error", replicas: "0/1", issue: "web-1 : CrashLoopBackOff",
    });
  });

  it("does not call a starting app broken", () => {
    expect(appHealth(app(0, 1, [pod("web-1", false, "ContainerCreating")])).state).toBe("pending");
  });

  it("separates never deployed from unknown", () => {
    expect(appHealth(app(0, 0))).toEqual({ state: "idle", replicas: null, issue: null });
    expect(appHealth(app(0, 0, [], ["Live app status is not available"]))).toEqual({
      state: "unknown", replicas: null, issue: "Le cluster ne répond pas",
    });
  });
});

describe("serviceState", () => {
  function acme(pods: LivePod[], warnings: string[] = []) {
    const value = project("acme", "running", warnings);
    value.services = { postgres: "dedicated", keycloak: "shared" };
    value.live = { deployments: [], pods, services: [], ingresses: [], pvcs: [] };
    return value;
  }

  it("reads a dedicated service from its own pod", () => {
    expect(serviceState(acme([pod("acme-postgres-0", true)]), "postgres")).toBe("running");
    expect(serviceState(acme([pod("acme-postgres-0", false, "CrashLoopBackOff")]), "postgres")).toBe("error");
    expect(serviceState(acme([pod("acme-postgres-0", false)]), "postgres")).toBe("pending");
  });

  it("ignores pods that only look alike", () => {
    expect(serviceState(acme([pod("postgres-exporter-0", true)]), "postgres")).toBe("idle");
  });

  it("does not guess the state of a hosted service, or of a cluster that is down", () => {
    expect(serviceState(acme([]), "keycloak")).toBeNull();
    const down = acme([], offline);
    down.status = "unknown";
    expect(serviceState(down, "postgres")).toBe("unknown");
  });
});

describe("readableWarning", () => {
  it("explains a missing live state in plain words", () => {
    expect(readableWarning("Live app status is not available")).toBe("Le cluster ne répond pas");
    expect(readableWarning("Unable to resolve live app status via control-plane runtime helper: x")).toBe(
      "Le cluster ne répond pas"
    );
    expect(readableWarning("quota exceeded")).toBe("quota exceeded");
  });
});

describe("healthMessage", () => {
  it("never says that nothing is deployed when the cluster gave no answer", () => {
    expect(healthMessage("app", "unknown")).toBe("L’état de l’application est inconnu");
    expect(healthMessage("project", "unknown")).toBe("L’état du projet est inconnu");
    expect(healthMessage("app", "idle")).toBe("L’application n’est pas déployée");
  });

  it("does not call a starting app broken", () => {
    expect(healthMessage("app", "pending")).toBe("L’application n’est pas entièrement prête");
    expect(healthMessage("app", "error")).toBe("L’application ne fonctionne pas");
  });
});
