import { serviceLabel } from "./services";
import type { RequirementProblem, ServiceConnection } from "./types";

/** A value that the platform does not know: a person writes it. */
export const CUSTOM = "custom";

export const VALUE_LABELS: Record<string, string> = {
  url: "Adresse complète (URL)",
  host: "Hôte",
  port: "Port",
  database: "Nom de la base",
  user: "Utilisateur",
  password: "Mot de passe",
  endpoint: "Point d’accès",
  region: "Région",
  bucket: "Bucket",
  accessKey: "Clé d’accès",
  secretKey: "Clé secrète",
  realm: "Realm",
  issuer: "Émetteur (issuer)",
  clientId: "Identifiant du client",
  clientSecret: "Secret du client",
  [CUSTOM]: "Valeur saisie à la main",
};

/** One sentence for each service and kind of problem, with all its variables. */
export function problemTexts(problems: RequirementProblem[]): string[] {
  const groups = new Map<string, { problem: RequirementProblem; variables: string[] }>();
  for (const problem of problems) {
    const key = [problem.app, problem.service, problem.reason].join("/");
    const group = groups.get(key) ?? { problem, variables: [] };
    if (problem.variable) group.variables.push(problem.variable);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ problem, variables }) => {
    const label = serviceLabel(problem.service);
    const app = problem.app ?? "l’application";
    const names = variables.join(", ");
    if (problem.reason === "service") return `${app} a besoin de ${label}, que le projet n’a pas encore.`;
    if (problem.reason === "custom") return `${app} attend une valeur pour ${names}.`;
    return `${label} ne fournit pas encore ${names} à ${app}. Déployez le projet pour créer le service.`;
  });
}

export function suggestionText(connection: ServiceConnection): string {
  const empty = connection.hints.filter((hint) => !hint.provided).map((hint) => hint.variable);
  return [
    connection.inLogs && "Ses logs montrent une connexion impossible.",
    empty.length > 0 && `${empty.join(", ")} ${empty.length > 1 ? "n’ont" : "n’a"} pas de valeur.`,
  ]
    .filter(Boolean)
    .join(" ");
}

export type ConnectionRow = { name: string; value: string; text: string };
type Connection = { variables: Record<string, string>; values: Record<string, string> };

/** `known`: variables that already have a value in the app, kept when nothing is typed. */
export function buildConnection(rows: ConnectionRow[], known: string[]): Connection | { error: string } {
  if (rows.length === 0) return { error: "Ajoutez au moins une variable." };
  const result: Connection = { variables: {}, values: {} };
  for (const { name: typed, value, text } of rows) {
    const name = typed.trim();
    if (!name) return { error: "Chaque variable doit avoir un nom." };
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      return { error: `« ${name} » n’est pas un nom valide : lettres, chiffres et _ seulement.` };
    }
    if (Object.hasOwn(result.variables, name)) return { error: `« ${name} » est présente deux fois.` };
    result.variables[name] = value;
    if (value !== CUSTOM) continue;
    if (text) result.values[name] = text;
    else if (!known.includes(name)) return { error: `Saisissez une valeur pour ${name}.` };
  }
  return result;
}
