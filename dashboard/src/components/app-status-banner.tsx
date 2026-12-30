"use client";

import type { AppInfo } from "@/lib/types";

export function AppStatusBanner({ app }: { app: AppInfo }) {
  const deployments = app.live.deployments;
  const pods = app.live.pods;
  const warnings = app.warnings ?? [];

  const totalReady = deployments.reduce((s, d) => s + (d.readyReplicas ?? 0), 0);
  const totalReplicas = deployments.reduce((s, d) => s + (d.replicas ?? 0), 0);

  const podWithIssue = pods.find((p) => (p.waitingReason && !["ContainerCreating", "PodInitializing"].includes(p.waitingReason)) || p.phase === "Failed");
  const hasIngressNoUrl = !!app.ingress?.host && !app.url;

  let state: "healthy" | "degraded" | "down" | "idle" = "idle";
  let message = "État inconnu";
  let hint = "Lisez les déploiements et les logs";

  if (totalReplicas === 0) {
    state = "idle";
    message = "L’application n’est pas déployée";
    hint = "Déployez l’application pour la mettre en ligne";
  } else if (podWithIssue) {
    state = totalReady > 0 ? "degraded" : "down";
    message = podWithIssue.waitingReason
      ? `Un pod est bloqué : ${podWithIssue.waitingReason}`
      : "Un pod a échoué";
    hint = "Lisez les événements et les logs";
  } else if (warnings.length > 0) {
    state = "degraded";
    message = "L’application tourne, avec des avertissements";
    hint = "Lisez les avertissements";
  } else if (hasIngressNoUrl) {
    state = "degraded";
    message = "L’adresse publique n’est pas encore disponible";
    hint = "Vérifiez l’entrée réseau";
  } else if (totalReady === totalReplicas && totalReplicas > 0) {
    state = "healthy";
    message = "L’application fonctionne";
    hint = app.url ? "Son adresse publique est disponible" : "Accessible depuis le cluster seulement";
  } else if (totalReady > 0) {
    state = "degraded";
    message = "L’application est partiellement disponible";
    hint = "Des instances ne sont pas prêtes";
  } else {
    state = "down";
    message = "L’application ne répond pas";
    hint = "Lisez les logs et les événements";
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
