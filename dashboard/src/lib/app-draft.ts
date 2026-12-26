import type { ContractDraftInput } from "./contract-draft";
import { parseQuantity } from "./diagnostics";

export type AppDraft = Required<Omit<ContractDraftInput, "sourceType" | "projectName">> & { sourceType: "image" | "git" };
export type DraftErrors = Partial<Record<keyof AppDraft, string>>;

export const NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
export const NAME_HELP = "Lettres minuscules, chiffres et tirets, sans tiret au début ni à la fin.";

export const emptyDraft: AppDraft = {
  name: "",
  profile: "default",
  sourceType: "image",
  image: "",
  repo: "",
  ref: "main",
  dockerfile: "Dockerfile",
  context: ".",
  registry: "",
  port: "",
  host: "",
  replicas: "1",
  cpuRequest: "100m",
  cpuLimit: "500m",
  memoryRequest: "128Mi",
  memoryLimit: "512Mi",
};

export function sourceReady(draft: AppDraft): boolean {
  return draft.sourceType === "git"
    ? draft.repo.trim() !== "" && draft.registry.trim() !== ""
    : draft.image.trim() !== "";
}

/** Values that are filled in but wrong. An empty name or source is only incomplete. */
export function draftErrors(draft: AppDraft): DraftErrors {
  const errors: DraftErrors = {};
  const whole = (value: string, min: number, max: number) =>
    /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max;

  if (draft.name && !NAME.test(draft.name)) errors.name = NAME_HELP;
  if (draft.port && !whole(draft.port, 1, 65535)) errors.port = "Un nombre entre 1 et 65535.";
  if (!whole(draft.replicas, 1, 100)) errors.replicas = "Un nombre entre 1 et 100.";

  for (const metric of ["cpu", "memory"] as const) {
    const example = metric === "cpu" ? "Par exemple 250m ou 1." : "Par exemple 256Mi ou 1Gi.";
    const request = parseQuantity(metric, draft[`${metric}Request`]);
    const limit = parseQuantity(metric, draft[`${metric}Limit`]);
    if (request === null) errors[`${metric}Request`] = example;
    if (limit === null) errors[`${metric}Limit`] = example;
    if (request !== null && limit !== null && request > limit) {
      errors[`${metric}Request`] = "Ne doit pas dépasser le maximum.";
    }
  }
  return errors;
}
