import type { AppStatus, ProjectInfo } from "./types";

export type Tone = "ok" | "attention" | "unknown";

const URGENCY: Record<AppStatus, number> = { error: 0, pending: 1, unknown: 2, running: 3 };

export const STATUS_LABELS: Record<AppStatus, string> = {
  running: "En ligne",
  pending: "En attente",
  error: "En erreur",
  unknown: "Inconnu",
};

const FALLBACK_ISSUES: Record<AppStatus, string | null> = {
  running: null,
  pending: "Démarrage incomplet",
  error: "Au moins un composant est en erreur",
  unknown: "État non disponible",
};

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

  const attention = projects.filter((p) => p.status === "error" || p.status === "pending").length;
  if (attention > 0) {
    return {
      tone: "attention",
      title: attention === 1 ? "1 projet demande votre attention" : `${attention} projets demandent votre attention`,
    };
  }

  if (projects.length < total) return { tone: "unknown", title: "Vérification des projets…" };

  const unknown = projects.filter((p) => p.status !== "running").length;
  if (unknown === total) return { tone: "unknown", title: "État des projets inconnu" };
  if (unknown > 0) {
    return {
      tone: "unknown",
      title: unknown === 1 ? "1 projet dans un état inconnu" : `${unknown} projets dans un état inconnu`,
    };
  }

  return { tone: "ok", title: "Tout fonctionne" };
}

export function sortByUrgency(projects: ProjectInfo[]): ProjectInfo[] {
  return [...projects].sort(
    (a, b) => (URGENCY[a.status] ?? 2) - (URGENCY[b.status] ?? 2) || a.name.localeCompare(b.name)
  );
}

/** Why a project needs a look, or null when there is nothing to say. */
export function describeIssue(project: ProjectInfo): string | null {
  const warning = project.warnings[0]?.split("\n")[0].trim();
  if (!warning) return FALLBACK_ISSUES[project.status] ?? null;
  // klog lines from kubectl, e.g. "E1226 17:10:51.576184 17182 memcache.go:265] ..."
  if (/^[EWIF]\d{4} \d{2}:\d{2}/.test(warning)) return "Le cluster ne répond pas";
  return warning;
}

export function operationLabel(type: string, target?: Record<string, unknown>): string {
  const label = OPERATION_LABELS[type] ?? type;
  return typeof target?.name === "string" && target.name ? `${label} · ${target.name}` : label;
}
