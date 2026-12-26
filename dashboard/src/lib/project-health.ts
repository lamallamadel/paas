import type { AppStatus, ProjectInfo } from "./types";

export type Tone = "ok" | "attention" | "unknown";

/** What users see. "idle" means that nothing is deployed, "unknown" that the cluster gave no answer. */
export type HealthState = AppStatus | "idle";

const URGENCY: Record<HealthState, number> = { error: 0, pending: 1, unknown: 2, running: 3, idle: 4 };

const FALLBACK_ISSUES: Record<HealthState, string | null> = {
  running: null,
  pending: "Démarrage incomplet",
  error: "Au moins un composant est en erreur",
  unknown: "État non disponible",
  idle: null,
};

export function projectState(project: ProjectInfo): HealthState {
  // The API answers "unknown" for both cases, but only failures come with a warning.
  return project.status === "unknown" && project.warnings.length === 0 ? "idle" : project.status;
}

/** State of one app, from the deployment that carries its name. */
export function appState(project: ProjectInfo, app: string): { state: HealthState; replicas: string | null } {
  const deployment = project.live?.deployments?.find((item) => item.name === app);
  if (!deployment) {
    return { state: projectState(project) === "unknown" ? "unknown" : "idle", replicas: null };
  }
  const { readyReplicas: ready, replicas } = deployment;
  const state = replicas === 0 ? "idle" : ready >= replicas ? "running" : ready > 0 ? "pending" : "error";
  return { state, replicas: `${ready}/${replicas}` };
}

const OPERATION_LABELS: Record<string, string> = {
  "platform.restart": "Redémarrage de la plateforme",
  "app.build": "Construction",
  "app.deploy": "Déploiement",
  "app.refresh": "Actualisation",
  "app.restart": "Redémarrage",
  "app.delete": "Suppression",
  "project.create": "Création de projet",
  "project.deploy": "Déploiement du projet",
  "project.delete": "Suppression du projet",
  "project.service.add": "Ajout d’un service",
  "project.service.remove": "Suppression d’un service",
  "project.service.attach": "Rattachement d’un service",
  "project.service.detach": "Détachement d’un service",
  "project.app.addRef": "Ajout d’une application",
};

/** One sentence for the whole platform. `total` is the number of projects expected. */
export function summarizeProjects(projects: ProjectInfo[], total: number): { tone: Tone; title: string } {
  if (total === 0) return { tone: "ok", title: "Aucun projet pour le moment" };

  const states = projects.map(projectState);
  const attention = states.filter((state) => state === "error" || state === "pending").length;
  if (attention > 0) {
    return {
      tone: "attention",
      title: attention === 1 ? "1 projet demande votre attention" : `${attention} projets demandent votre attention`,
    };
  }

  if (projects.length < total) return { tone: "unknown", title: "Vérification des projets…" };

  const unknown = states.filter((state) => state === "unknown").length;
  if (unknown === total) return { tone: "unknown", title: "État des projets inconnu" };
  if (unknown > 0) {
    return {
      tone: "unknown",
      title: unknown === 1 ? "1 projet dans un état inconnu" : `${unknown} projets dans un état inconnu`,
    };
  }

  if (states.every((state) => state === "idle")) return { tone: "ok", title: "Aucun projet déployé" };
  return { tone: "ok", title: "Tout fonctionne" };
}

export function sortByUrgency(projects: ProjectInfo[]): ProjectInfo[] {
  return [...projects].sort(
    (a, b) => URGENCY[projectState(a)] - URGENCY[projectState(b)] || a.name.localeCompare(b.name)
  );
}

/** Why a project needs a look, or null when there is nothing to say. */
export function describeIssue(project: ProjectInfo): string | null {
  const warning = project.warnings[0] && readableWarning(project.warnings[0]);
  if (warning) return warning;
  const stuck = project.live?.pods?.find((pod) => pod.waitingReason);
  if (stuck) return `${stuck.name} : ${stuck.waitingReason}`;
  return FALLBACK_ISSUES[projectState(project)];
}

export function readableWarning(warning: string): string {
  const line = warning.split("\n")[0].trim();
  // klog lines from kubectl, e.g. "resources: E1226 17:10:51.576184 17182 memcache.go:265] ..."
  if (/^(resources: )?[EWIF]\d{4} \d{2}:\d{2}/.test(line) || line === "Live project status is not available") {
    return "Le cluster ne répond pas";
  }
  return line;
}

export function operationLabel(type: string, target?: Record<string, unknown>): string {
  const label = OPERATION_LABELS[type] ?? type;
  return typeof target?.name === "string" && target.name ? `${label} · ${target.name}` : label;
}
