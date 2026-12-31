import type { AppInfo, AppStatus, LiveDeployment, LivePod, ProjectInfo } from "./types";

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

const STARTING = new Set(["ContainerCreating", "PodInitializing"]);

function podFailure(pods: LivePod[]): LivePod | undefined {
  return pods.find((pod) => pod.phase === "Failed" || (pod.waitingReason && !STARTING.has(pod.waitingReason)));
}

function deploymentState({ readyReplicas: ready, replicas }: LiveDeployment, pods: LivePod[]): HealthState {
  if (replicas === 0) return "idle";
  if (ready >= replicas) return "running";
  const starting = pods.some((pod) => pod.waitingReason && STARTING.has(pod.waitingReason)) && !podFailure(pods);
  return ready > 0 || starting ? "pending" : "error";
}

/** State of one app, from the deployment that carries its name. */
export function appState(project: ProjectInfo, app: string): { state: HealthState; replicas: string | null } {
  const deployment = project.live?.deployments?.find((item) => item.name === app);
  if (!deployment) {
    return { state: projectState(project) === "unknown" ? "unknown" : "idle", replicas: null };
  }
  // Deployment pods are named <app>-<replicaset>-<id>.
  const pods = (project.live.pods ?? []).filter((pod) => pod.name.replace(/-[^-]+-[^-]+$/, "") === app);
  return {
    state: deploymentState(deployment, pods),
    replicas: `${deployment.readyReplicas}/${deployment.replicas}`,
  };
}

/** Same as appState, from the app payload, with the reason when something is wrong. */
export function appHealth(app: AppInfo): { state: HealthState; replicas: string | null; issue: string | null } {
  const pods = app.live.pods;
  const deployment = app.live.deployments.find((item) => item.name === app.name) ?? app.live.deployments[0];
  const state = deployment ? deploymentState(deployment, pods) : app.warnings.length > 0 ? "unknown" : "idle";
  const failure = state === "running" ? undefined : podFailure(pods);
  return {
    state,
    replicas: deployment ? `${deployment.readyReplicas}/${deployment.replicas}` : null,
    issue: failure
      ? `${failure.name} : ${failure.waitingReason ?? failure.phase}`
      : app.warnings[0]
        ? readableWarning(app.warnings[0])
        : FALLBACK_ISSUES[state],
  };
}

/** Pods of a dedicated service: a StatefulSet named <project>-<service>. */
export function servicePods(project: ProjectInfo, service: string): LivePod[] {
  const prefix = `${project.name}-${service}-`;
  return (project.live?.pods ?? []).filter(
    (pod) => pod.name.startsWith(prefix) && /^\d+$/.test(pod.name.slice(prefix.length))
  );
}

/** Null for a hosted service: it runs outside the project, so its state is not known here. */
export function serviceState(project: ProjectInfo, service: string): HealthState | null {
  if (project.services?.[service as keyof ProjectInfo["services"]] !== "dedicated") return null;
  const pods = servicePods(project, service);
  if (pods.length === 0) return projectState(project) === "unknown" ? "unknown" : "idle";
  if (podFailure(pods)) return "error";
  return pods.every((pod) => pod.phase === "Running" && pod.readyContainers === pod.totalContainers)
    ? "running"
    : "pending";
}

const OPERATION_LABELS: Record<string, string> = {
  "platform.restart": "Redémarrage d’un composant",
  "app.build": "Construction",
  "app.deploy": "Déploiement",
  "app.release": "Déploiement automatique",
  "app.refresh": "Actualisation",
  "app.rollback": "Retour à une version",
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
  "app.contract": "Création d’un contrat",
  "app.settings": "Modification d’une application",
  "app.secret.set": "Enregistrement d’un secret",
  "app.secret.remove": "Suppression d’un secret",
  "app.hook.create": "Création de l’adresse de déploiement",
  "app.hook.remove": "Suppression de l’adresse de déploiement",
};

/** One sentence for the whole platform. `total` is the number of projects expected. */
export function countProjects(projects: ProjectInfo[]) {
  const states = projects.flatMap((project) => (project.apps ?? []).map((app) => appState(project, app).state));
  const count = (state: HealthState) => states.filter((item) => item === state).length;
  return {
    apps: states.length,
    running: count("running"),
    failing: count("error"),
    unknown: count("unknown"),
    services: projects.flatMap((project) => Object.values(project.services ?? {})).filter((mode) => mode !== "none").length,
  };
}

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
  if (
    /^(resources: )?[EWIF]\d{4} \d{2}:\d{2}/.test(line) ||
    /^Live (project|app) status is not available/.test(line) ||
    line.startsWith("Unable to resolve live app status")
  ) {
    return "Le cluster ne répond pas";
  }
  return line;
}

export function operationLabel(type: string, target?: Record<string, unknown>): string {
  const label = OPERATION_LABELS[type] ?? type;
  return typeof target?.name === "string" && target.name ? `${label} · ${target.name}` : label;
}
