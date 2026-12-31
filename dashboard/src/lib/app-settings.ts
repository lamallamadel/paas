export type AppSettings = {
  image?: string;
  replicas?: number;
  host?: string;
  /** New values. null removes a variable. */
  variables?: Record<string, string | null>;
};

type Current = { image: string; replicas?: number; ingress?: { host: string } | null };
type Typed = { image: string | null; replicas: string; host: string | null };

/** Only what the person changed: the rest may have changed meanwhile. */
export function settingsChanges(app: Current, typed: Typed): AppSettings {
  const changes: AppSettings = {};
  const image = typed.image?.trim();
  if (image && image !== app.image) changes.image = image;
  const replicas = Number(typed.replicas);
  if (replicas !== (app.replicas ?? 1)) changes.replicas = replicas;
  const host = typed.host?.trim().toLowerCase();
  if (host && host !== app.ingress?.host) changes.host = host;
  return changes;
}

const REFUSALS: Record<string, string> = {
  built: "Cette image est construite depuis le dépôt de l’application. Relancez plutôt une construction.",
  volume: "Cette application a un volume : une seule instance est possible, sinon ses fichiers seraient abîmés.",
  "host-used": "Cette adresse est déjà utilisée par une autre application.",
  internal: "Cette application n’a pas d’adresse publique.",
  secret: "Cette variable est un secret : modifiez-la comme un secret.",
  variable: "Ce nom ou cette valeur de variable n’est pas accepté.",
  invalid: "Une valeur n’est pas acceptée. Vérifiez l’image et l’adresse : certaines adresses sont réservées à la plateforme.",
};

export function refusalText(status: number, code?: string): string {
  if (status === 403) return "Votre rôle ne permet pas de modifier cette application.";
  return (status === 400 && code && REFUSALS[code]) || "La modification n’a pas pu être enregistrée.";
}

/** Throws a message that can be shown. */
export async function saveSettings(app: string, changes: AppSettings): Promise<void> {
  const response = await fetch(`/api/apps/${app}/settings`, { method: "PATCH", body: JSON.stringify(changes) });
  if (response.ok) return;
  const { code } = await response.json().catch(() => ({ code: undefined }));
  throw new Error(refusalText(response.status, code));
}
