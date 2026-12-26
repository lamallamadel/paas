import type { AppBuildStatusPayload, AppDoctorPayload } from "./types";

export type Metric = "cpu" | "memory";
export type Point = { time: number; value: number };

/**
 * Pods of a Deployment are named <app>-<replicaset>-<5 characters>.
 * A plain "<app>.*" would also match other apps, such as "api-gateway" for "api".
 */
export function podPattern(app: string): string {
  return `${app}-[a-z0-9]+-[a-z0-9]{5}`;
}

// Matched on the text, because Promtail sets no level label and many apps do not log JSON.
const LEVEL_WORDS: Record<string, string> = {
  error: "error|fatal|panic|critical",
  warn: "warn|warning",
};

export function logQuery(namespace: string, app: string, search: { filter?: string; level?: string } = {}): string {
  let query = `{namespace="${namespace}",pod=~"${podPattern(app)}"}`;
  const words = search.level && Object.hasOwn(LEVEL_WORDS, search.level) ? LEVEL_WORDS[search.level] : null;
  if (words) query += ` |~ "(?i)\\\\b(${words})\\\\b"`;
  // LogQL strings use the same escapes as JSON.
  if (search.filter) query += ` |= ${JSON.stringify(search.filter)}`;
  return query;
}

const Ki = 1024;
const Mi = Ki * 1024;
const Gi = Mi * 1024;
const MEMORY_UNITS: Record<string, number> = { "": 1, Ki, Mi, Gi, k: 1e3, M: 1e6, G: 1e9 };

/** CPU in cores, memory in bytes. Null when the value is missing or not understood. */
export function parseQuantity(metric: Metric, text: string | null | undefined): number | null {
  const match = /^(\d+(?:\.\d+)?)([a-zA-Z]*)$/.exec(text ?? "");
  if (!match) return null;
  const scale = metric === "cpu" ? { "": 1, m: 1e-3, u: 1e-6, n: 1e-9 }[match[2]] : MEMORY_UNITS[match[2]];
  return scale === undefined ? null : Number(match[1]) * scale;
}

const decimal = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });

export function formatQuantity(metric: Metric, value: number): string {
  if (value === 0) return "0";
  if (metric === "cpu") {
    if (value >= 1) return decimal.format(value);
    return value < 0.01 ? `${decimal.format(value * 1000)}m` : `${Math.round(value * 1000)}m`;
  }
  if (value >= Gi) return `${decimal.format(value / Gi)} Gi`;
  return value < 10 * Mi ? `${decimal.format(value / Mi)} Mi` : `${Math.round(value / Mi)} Mi`;
}

/** Round values from zero up to at least `max`. */
export function axisTicks(metric: Metric, max: number): number[] {
  const unit = metric === "cpu" ? (max >= 2 ? 1 : 1e-3) : max >= Gi ? Gi : Mi;
  const highest = Math.max(max / unit, 1);
  const rough = highest / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough)!;
  const count = Math.ceil(highest / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, index) => Number((index * step).toPrecision(6)) * unit);
}

/** Missing samples show as a gap instead of a straight line. */
export function splitAtGaps(points: Point[]): Point[][] {
  const steps = points.slice(1).map((point, index) => point.time - points[index].time);
  const usual = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)] ?? 0;
  const parts: Point[][] = [];
  points.forEach((point, index) => {
    if (index === 0 || point.time - points[index - 1].time > usual * 2.5) parts.push([]);
    parts[parts.length - 1].push(point);
  });
  return parts;
}

/** Deploying a git app starts its build, so it does not need an image yet. */
export function canStartDeploy(build: AppBuildStatusPayload | null): boolean {
  if (!build || build.deployable) return true;
  return build.sourceType === "git" && Boolean(build.repoConfigured) && !["running", "pending"].includes(build.status);
}

export function buildMessage(build: AppBuildStatusPayload | null): string | null {
  if (!build) return null;
  if (build.sourceType === "git") {
    if (!build.repoConfigured) return "Le dépôt Git n’est pas configuré.";
    switch (build.status) {
      case "not_started":
        return "L’image sera construite depuis le dépôt Git au premier déploiement.";
      case "pending":
      case "running":
        return "L’image est en cours de construction.";
      case "failed":
        return "La dernière construction de l’image a échoué.";
      case "succeeded":
        return "L’image est construite depuis le dépôt Git.";
      default:
        return "L’état de la construction n’est pas disponible.";
    }
  }
  if (build.imagePlaceholder) return "L’image est encore provisoire : indiquez la vraie image dans le contrat.";
  if (!build.imageConfigured) return "Aucune image n’est configurée dans le contrat.";
  return "L’image vient directement du contrat, sans construction.";
}

export function recentFirst<T extends { lastTimestamp?: string | null }>(events: T[]): T[] {
  return [...events].sort((a, b) => (b.lastTimestamp ?? "").localeCompare(a.lastTimestamp ?? ""));
}

const CHECKS: Record<string, string> = {
  "Contract validation": "Contrat",
  "Bundle render": "Génération des manifestes",
  "Kustomize build": "Assemblage Kustomize",
  "Cluster connectivity": "Accès au cluster",
  "Live resources": "Ressources déployées",
};

const MESSAGES: Record<string, string> = {
  "Contract is valid": "Le contrat est valide",
  "Render succeeded": "Les manifestes ont été générés",
  "Build succeeded": "Les manifestes s’assemblent sans erreur",
  "Cluster reachable": "Le cluster répond",
  "Cluster is not reachable": "Le cluster ne répond pas",
  "No live resources found in cluster for this app": "Rien n’est déployé pour cette application",
  "No live resources found in cluster for this project": "Rien n’est déployé pour ce projet",
};

/** Errors come from the tools themselves: their text is kept as it is. */
export function doctorText(step: AppDoctorPayload["steps"][number]): { label: string; message: string } {
  const files = /^(\d+) files rendered$/.exec(step.message);
  const live = /^(\d+) deployment\(s\), (\d+) pod\(s\)$/.exec(step.message);
  return {
    label: CHECKS[step.name] ?? step.name,
    message: files
      ? `Fichiers générés : ${files[1]}`
      : live
        ? `Déploiements : ${live[1]}, pods : ${live[2]}`
        : (MESSAGES[step.message] ?? step.message),
  };
}
