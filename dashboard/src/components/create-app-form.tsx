"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { draftErrors, emptyDraft, NAME_HELP, sourceReady, type AppDraft } from "@/lib/app-draft";
import { useAccess } from "@/lib/use-access";
import { field, primaryButton, secondaryButton } from "./detail";
import { panel } from "./project-list";
import { StatusText } from "./status-text";

type Repo = { full_name: string; html_url: string; default_branch: string };
type Check = { state: "ok" | "error" | "unavailable"; errors: string[]; yaml: string };

const SOURCES = [
  { value: "image", label: "Image existante", description: "Déjà publiée dans un registre" },
  { value: "git", label: "Dépôt Git", description: "L’image est construite par la plateforme" },
] as const;

export function CreateAppForm({ projectName, domain }: { projectName: string; domain: string }) {
  const router = useRouter();
  const { access, can } = useAccess({ project: projectName });
  const [draft, setDraft] = useState<AppDraft>(emptyDraft);
  const [repos, setRepos] = useState<Repo[]>([]);
  const [check, setCheck] = useState<Check | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const repoList = useId();

  const errors = draftErrors(draft);
  const complete = draft.name !== "" && sourceReady(draft) && Object.keys(errors).length === 0;
  const allowed = access === null || can("create");
  const admin = can("platform:restart");

  function set<K extends keyof AppDraft>(key: K, value: AppDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  // Suggestions only: without a GitHub token, the address is typed by hand.
  const git = draft.sourceType === "git";
  useEffect(() => {
    if (!git || !admin) return;
    fetch("/api/github/repos")
      .then((response) => (response.ok ? response.json() : { repos: [] }))
      .then((data) => setRepos(data.repos ?? []))
      .catch(() => setRepos([]));
  }, [git, admin]);

  async function findBranch() {
    const repo = draft.repo.trim();
    if (!repo) return;
    const known = repos.find((item) => item.html_url === repo)?.default_branch;
    if (!known && !admin) return;
    const branch =
      known ??
      (await fetch(`/api/github/branch?repo=${encodeURIComponent(repo)}`)
        .then((response) => response.json())
        .then((data) => data.default_branch as string | undefined)
        .catch(() => undefined));
    // Keep a branch the user chose.
    if (branch) setDraft((current) => (current.ref === emptyDraft.ref ? { ...current, ref: branch } : current));
  }

  useEffect(() => {
    setCheck(null);
    if (!complete) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      let next: Check;
      try {
        const response = await fetch("/api/contracts/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...draft, projectName }),
        });
        const data = await response.json();
        next = response.ok
          ? { state: data.valid ? "ok" : "error", errors: data.errors ?? [], yaml: data.yaml ?? "" }
          : { state: "unavailable", errors: [data.detail || data.error].filter(Boolean), yaml: "" };
      } catch {
        next = { state: "unavailable", errors: [], yaml: "" };
      }
      if (active) setCheck(next);
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [draft, projectName, complete]);

  async function create(deploy: boolean) {
    if (check?.state !== "ok" || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${projectName}/apps`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...draft,
          ...(git ? { image: "" } : { repo: "", registry: "" }),
          deploy,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error([data.error, data.detail].filter(Boolean).join(" : "));
      if (data.warning) {
        setCreated(data.warning);
        return;
      }
      router.push(`/projects/${projectName}/apps/${draft.name}${deploy ? "/deployments" : ""}`);
    } catch (err) {
      setError((err instanceof Error && err.message) || "L’application n’a pas pu être créée.");
    } finally {
      setSubmitting(false);
    }
  }

  if (!allowed) {
    return <p className={`px-5 py-4 text-sm ${panel}`}>Votre rôle ne permet pas de créer une application.</p>;
  }

  if (created) {
    return (
      <div role="alert" className={`space-y-4 p-5 text-sm ${panel}`}>
        <h1 className="text-xl font-semibold">{draft.name} est créée, mais pas déployée</h1>
        <p className="text-[var(--color-text-muted)] [overflow-wrap:anywhere]">{created}</p>
        <button
          type="button"
          onClick={() => router.push(`/projects/${projectName}/apps/${draft.name}/deployments`)}
          className={primaryButton}
        >
          Voir ses déploiements
        </button>
      </div>
    );
  }

  const input = (key: keyof AppDraft, label: string, extra: Partial<FieldProps> = {}) => (
    <Field label={label} value={draft[key]} error={errors[key]} onChange={(value) => set(key, value as never)} {...extra} />
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-[28px] font-semibold leading-tight">Nouvelle application</h1>
        <p className="mt-1.5 text-sm text-[var(--color-text-muted)]">Dans le projet {projectName}.</p>
      </div>

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            create(true);
          }}
          className="max-w-2xl space-y-6"
        >
          {input("name", "Nom", { help: NAME_HELP, required: true })}

          <fieldset>
            <legend className="pb-2 text-sm font-medium">Origine</legend>
            <div className="grid rounded-lg border border-[var(--color-border)] py-1 sm:grid-cols-2">
              {SOURCES.map((source) => (
                <label key={source.value} className="flex min-h-11 cursor-pointer items-start gap-3 px-4 py-2.5 text-sm">
                  <input
                    type="radio"
                    name="source"
                    checked={draft.sourceType === source.value}
                    onChange={() => set("sourceType", source.value)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-primary)]"
                  />
                  <span>
                    <span className="block font-medium">{source.label}</span>
                    <span className="block text-[var(--color-text-muted)]">{source.description}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {git ? (
            <>
              {access && !admin && (
                <p className="max-w-prose text-sm text-[var(--color-text-muted)]">
                  La première construction d’un dépôt doit être lancée par un administrateur de la plateforme.
                </p>
              )}
              {input("repo", "Adresse du dépôt", {
                help: "Par exemple https://github.com/mon-org/mon-app",
                required: true,
                list: repoList,
                onBlur: findBranch,
              })}
              <datalist id={repoList}>
                {repos.map((repo) => (
                  <option key={repo.full_name} value={repo.html_url}>
                    {repo.full_name}
                  </option>
                ))}
              </datalist>
              {input("registry", "Registre où publier l’image", {
                help: "Par exemple ghcr.io/mon-org",
                required: true,
              })}
              <div className="grid gap-6 sm:grid-cols-2">
                {input("ref", "Branche ou tag")}
                {input("dockerfile", "Dockerfile")}
              </div>
              {input("context", "Dossier de construction", { help: "Un point désigne la racine du dépôt." })}
            </>
          ) : (
            input("image", "Image", { help: "Par exemple ghcr.io/mon-org/mon-app:1.0", required: true })
          )}

          <details className="border-t border-[var(--color-border)] pt-4">
            <summary className="cursor-pointer text-sm font-medium">Réseau et ressources</summary>
            <div className="mt-5 grid gap-6 sm:grid-cols-2">
              {input("port", "Port de l’application", {
                placeholder: draft.profile === "nginx" ? "80" : "8080",
                inputMode: "numeric",
              })}
              {input("host", "Nom d’hôte", { placeholder: `${draft.name || "application"}.${domain}` })}
              <div className="sm:col-span-2">{input("replicas", "Instances", { inputMode: "numeric" })}</div>
              {input("cpuRequest", "CPU réservé")}
              {input("cpuLimit", "CPU maximum")}
              {input("memoryRequest", "Mémoire réservée")}
              {input("memoryLimit", "Mémoire maximum")}
              <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm sm:col-span-2">
                <input
                  type="checkbox"
                  checked={draft.profile === "nginx"}
                  onChange={(event) => set("profile", event.target.checked ? "nginx" : "default")}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-primary)]"
                />
                <span>
                  <span className="block font-medium">L’image est basée sur Nginx</span>
                  <span className="block text-[var(--color-text-muted)]">
                    Écoute sur le port 80 et dispose des dossiers temporaires dont Nginx a besoin.
                  </span>
                </span>
              </label>
            </div>
          </details>

          {error && (
            <p role="alert" className={`px-5 py-4 text-sm [overflow-wrap:anywhere] ${panel}`}>
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={check?.state !== "ok" || submitting} className={primaryButton}>
              {submitting ? "Création…" : "Créer et déployer"}
            </button>
            {/* A git app has no image until its first deployment builds it. */}
            {!git && (
              <button
                type="button"
                onClick={() => create(false)}
                disabled={check?.state !== "ok" || submitting}
                className={secondaryButton}
              >
                Créer sans déployer
              </button>
            )}
          </div>
        </form>

        <section aria-label="Contrat généré" className="min-w-0">
          <h2 className="pb-3 text-base font-semibold">Contrat généré</h2>
          <div role="status" className="pb-3 text-sm">
            {!complete ? (
              <span className="text-[var(--color-text-muted)]">
                {Object.keys(errors).length > 0
                  ? "Corrigez les champs signalés pour voir le contrat."
                  : "Indiquez un nom et une origine pour voir le contrat."}
              </span>
            ) : !check ? (
              <StatusText tone="progress">Vérification…</StatusText>
            ) : check.state === "ok" ? (
              <StatusText tone="ok">Contrat valide</StatusText>
            ) : (
              <>
                <StatusText tone="error">
                  {check.state === "error" ? "Contrat refusé" : "La vérification n’a pas abouti"}
                </StatusText>
                <ul className="mt-2 space-y-1 [overflow-wrap:anywhere]">
                  {check.errors.map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
          {check?.yaml && (
            <pre
              tabIndex={0}
              aria-label="Contrat"
              className="max-h-[640px] overflow-auto rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] p-5 font-mono text-[13px] leading-relaxed focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
            >
              {check.yaml}
            </pre>
          )}
        </section>
      </div>
    </div>
  );
}

type FieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  help?: string;
} & Pick<
  React.InputHTMLAttributes<HTMLInputElement>,
  "placeholder" | "required" | "inputMode" | "list" | "onBlur"
>;

function Field({ label, value, onChange, error, help, ...input }: FieldProps) {
  const id = useId();
  const note = error ?? help;
  return (
    <div className="text-sm">
      <label htmlFor={id} className="mb-2 block font-medium">
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        aria-invalid={Boolean(error)}
        aria-describedby={note ? `${id}-note` : undefined}
        className={field}
        {...input}
      />
      {note && (
        <p id={`${id}-note`} className={`mt-1.5 ${error ? "text-[var(--color-error)]" : "text-[var(--color-text-muted)]"}`}>
          {note}
        </p>
      )}
    </div>
  );
}
