import { healthMessage, type HealthState } from "@/lib/project-health";
import { StatusBadge } from "./status-badge";

const TONES: Record<HealthState, string> = {
  running: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  pending: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  error: "border-red-500/30 bg-red-500/10 text-red-300",
  unknown: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300",
  idle: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300",
};

/** The state of an app or a project: the only place of the page that tells it. */
export function StatusBanner({
  subject,
  state,
  issue,
  replicas,
  note,
}: {
  subject: "app" | "project";
  state: HealthState;
  issue: string | null;
  replicas: string | null;
  note?: string;
}) {
  return (
    <div className={`mb-6 rounded-xl border p-4 ${TONES[state]}`}>
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge status={state} />
        <span className="text-sm font-semibold">{healthMessage(subject, state)}</span>
        {replicas && <span className="text-xs opacity-80">{replicas} instances prêtes</span>}
        {note && <span className="text-xs opacity-80 md:ml-auto">{note}</span>}
      </div>
      {issue && <p className="mt-2 text-sm [overflow-wrap:anywhere]">{issue}</p>}
    </div>
  );
}
