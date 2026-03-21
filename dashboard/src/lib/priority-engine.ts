export type ModuleSignal = {
  name: string;
  status?: "ok" | "warn" | "error";
  error?: string;
};

export type PrioritizedModuleSignal = ModuleSignal & {
  score: number;
};

export function computePriority(modules: ModuleSignal[]): PrioritizedModuleSignal[] {
  return modules
    .map((m) => ({
      ...m,
      score:
        m.status === "error"
          ? 3
          : m.status === "warn"
          ? 2
          : 1,
    }))
    .sort((a, b) => b.score - a.score);
}
