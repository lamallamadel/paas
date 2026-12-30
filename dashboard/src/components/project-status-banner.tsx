"use client";

import type { ProjectInfo } from "@/lib/types";

export function ProjectStatusBanner({ project }: { project: ProjectInfo }) {
  const deployments = project.live?.deployments ?? [];
  const pods = project.live?.pods ?? [];
  const warnings = project.warnings ?? [];

  const totalReady = deployments.reduce((s, d) => s + (d.readyReplicas ?? 0), 0);
  const totalReplicas = deployments.reduce((s, d) => s + (d.replicas ?? 0), 0);

  const podIssue = pods.find((p) => p.phase === "Failed" || (p.waitingReason && !["ContainerCreating", "PodInitializing"].includes(p.waitingReason)));

  let state: "healthy" | "degraded" | "down" | "idle" = "idle";
  let message = "Rien n’est déployé";
  let hint = "Déployez le projet pour créer ses ressources";

  if (totalReplicas === 0) {
    state = "idle";
  } else if (podIssue) {
    state = totalReady > 0 ? "degraded" : "down";
    message = podIssue.waitingReason ? `${podIssue.name} : ${podIssue.waitingReason}` : "Un composant a échoué";
    hint = "Vérifiez les pods et les déploiements";
  } else if (warnings.length > 0) {
    state = "degraded";
    message = "Le projet a des avertissements";
    hint = "Lisez les avertissements";
  } else if (totalReady === totalReplicas) {
    state = "healthy";
    message = "Tout fonctionne";
    hint = "Rien à faire";
  } else if (totalReady > 0) {
    state = "degraded";
    message = "Partiellement disponible";
    hint = "Des instances ne sont pas prêtes";
  } else {
    state = "down";
    message = "Aucune instance n’est prête";
    hint = "Vérifiez les déploiements";
  }

  const tone =
    state === "healthy"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
      : state === "degraded"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
        : state === "down"
          ? "border-red-500/30 bg-red-500/10 text-red-300"
          : "border-zinc-500/30 bg-zinc-500/10 text-zinc-300";

  const label =
    state === "healthy"
      ? "En ligne"
      : state === "degraded"
        ? "Dégradé"
        : state === "down"
          ? "En panne"
          : "Non déployé";

  return (
    <div className={`mb-6 rounded-xl border p-4 ${tone}`}>
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex rounded-full border border-current/20 bg-black/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em]">
              {label}
            </span>
            <span className="text-sm font-semibold">{message}</span>
          </div>
          <div className="mt-1 text-xs opacity-80">
            {totalReady}/{totalReplicas} instances prêtes
            {warnings.length > 0 ? ` · ${warnings.length} avertissement${warnings.length > 1 ? "s" : ""}` : ""}
          </div>
        </div>

        <div className="text-xs font-medium uppercase tracking-[0.14em] opacity-80">
          {hint}
        </div>
      </div>
    </div>
  );
}
