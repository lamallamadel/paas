import { formatDate } from "./operations";
import type { Tone } from "./project-health";

export type PlatformStatus = "ok" | "warn" | "error" | "unknown";

export type PlatformPod = {
  name: string;
  namespace: string | null;
  deployment: string | null;
  phase: string;
  node: string | null;
  readyContainers: number;
  totalContainers: number;
  restartCount: number;
  waitingReason: string | null;
};

export type PlatformRoute = {
  namespace: string;
  ingress: string;
  host: string | null;
  path: string;
  service: string | null;
  servicePort: number | string | null;
};

export type PlatformBackup = {
  name: string;
  /** Set when the files of an app are saved, and not a database. */
  app?: string | null;
  namespace: string;
  lastSuccess: string | null;
  state: "ok" | "waiting" | "late";
};

export type PlatformModule = {
  status: PlatformStatus;
  pods?: PlatformPod[];
  pvc?: Array<{ name: string; status: string; storage: string | null }>;
  routes?: PlatformRoute[];
  /** null when the cluster did not tell. Only for the backups. */
  backups?: PlatformBackup[] | null;
  warnings?: string[];
};

export const PLATFORM_MODULES = [
  { name: "database", label: "Bases de données", description: "PostgreSQL de la plateforme : comptes, contrats et opérations" },
  { name: "cache", label: "Cache", description: "Redis de la plateforme" },
  { name: "auth", label: "Connexion", description: "Keycloak, qui gère les comptes et l’accès au dashboard" },
  { name: "messaging", label: "Messagerie", description: "NATS de la plateforme" },
  { name: "edge", label: "Entrée réseau", description: "Traefik, qui dirige les visiteurs vers les applications" },
  { name: "observability", label: "Observabilité", description: "Collecte des logs et des mesures" },
  { name: "backups", label: "Sauvegardes", description: "Copies chiffrées, faites toutes les 6 heures et gardées hors du cluster" },
] as const;

export type PlatformModuleName = (typeof PLATFORM_MODULES)[number]["name"];

const STATUS_LABELS: Record<PlatformStatus, string> = { ok: "En ligne", warn: "Dégradé", error: "Indisponible", unknown: "Inconnu" };
/** Nothing runs between two nights: the backups are not "online". */
const BACKUP_LABELS: Partial<Record<PlatformStatus, string>> = { ok: "À jour", warn: "À vérifier" };

export function moduleStatusLabel(name: PlatformModuleName, status: PlatformStatus): string {
  return (name === "backups" && BACKUP_LABELS[status]) || STATUS_LABELS[status];
}

export function countPlatform(statuses: PlatformStatus[]): Record<PlatformStatus, number> {
  const counts = { ok: 0, warn: 0, error: 0, unknown: 0 };
  for (const status of statuses) counts[status] += 1;
  return counts;
}

/** Same list as RESTARTABLE_NAMESPACES in the control plane, which has the final say. */
const RESTARTABLE_NAMESPACES = ["platform-shared", "platform-observability"];

export function restartableDeployments(pods: PlatformPod[]): Array<{ name: string; namespace: string }> {
  const found = new Map<string, { name: string; namespace: string }>();
  for (const { deployment, namespace } of pods) {
    if (deployment && namespace && RESTARTABLE_NAMESPACES.includes(namespace)) {
      found.set(`${namespace}/${deployment}`, { name: deployment, namespace });
    }
  }
  return [...found.values()];
}

export function describeBackup({ namespace, app, lastSuccess, state }: PlatformBackup) {
  const owner = namespace === "platform-shared" ? "Plateforme" : `Projet ${namespace.replace(/^project-/, "")}`;
  return {
    database: app ? `${owner} · fichiers de ${app}` : owner,
    tone: state === "late" ? ("error" as const) : state === "waiting" ? ("unknown" as const) : ("ok" as const),
    label: lastSuccess
      ? `Dernière : ${formatDate(lastSuccess)}`
      : state === "waiting"
        ? "Première sauvegarde cette nuit"
        : "Aucune sauvegarde réussie",
  };
}

export function summarizePlatform(statuses: PlatformStatus[]): { tone: Tone; title: string } {
  const attention = statuses.filter((status) => status === "error" || status === "warn").length;
  if (attention > 0) {
    return {
      tone: "attention",
      title: attention === 1 ? "1 composant demande votre attention" : `${attention} composants demandent votre attention`,
    };
  }
  const unknown = statuses.filter((status) => status === "unknown").length;
  if (unknown === statuses.length) return { tone: "unknown", title: "État de la plateforme inconnu" };
  if (unknown > 0) {
    return {
      tone: "unknown",
      title: unknown === 1 ? "1 composant dans un état inconnu" : `${unknown} composants dans un état inconnu`,
    };
  }
  return { tone: "ok", title: "Tout fonctionne" };
}
