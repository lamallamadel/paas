"use client";

import { useEffect, useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { draftErrors, emptyDraft, NAME_HELP, sourceReady, type AppDraft } from "@/lib/app-draft";
import { canPerformAction } from "@/lib/permissions";
import { panel, primaryButton, secondaryButton } from "./detail";
import { ContractPreview } from "./contract-preview";

type Repo = { full_name: string; html_url: string; default_branch: string };
type Check = { state: "ok" | "error" | "unavailable"; errors: string[]; yaml: string };

const STEPS = ["Identité", "Réseau", "Ressources"];

const SOURCES = [
  { value: "image", label: "Image" },
  { value: "git", label: "Dépôt Git" },
] as const;

const PROFILES = [
  { value: "default", label: "Standard" },
  { value: "nginx", label: "Nginx" },
] as const;

export function CreateAppForm({ projectName, domain }: { projectName: string; domain: string }) {
  const router = useRouter();
  const { data: session } = useSession();
  const [draft, setDraft] = useState<AppDraft>(emptyDraft);
  const [repos, setRepos] = useState<Repo[]>([]);
  const [check, setCheck] = useState<Check | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const repoList = useId();

  const errors = draftErrors(draft);
  const complete = draft.name !== "" && sourceReady(draft) && Object.keys(errors).length === 0;
  const allowed = !session || canPerformAction("create", session.roles);

  function set<K extends keyof AppDraft>(key: K, value: AppDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  // Suggestions only: without a GitHub token, the address is typed by hand.
  const git = draft.sourceType === "git";
  useEffect(() => {
    if (!git) return;
    fetch("/api/github/repos")
      .then((response) => (response.ok ? response.json() : { repos: [] }))
      .then((data) => setRepos(data.repos ?? []))
      .catch(() => setRepos([]));
  }, [git]);

  async function findBranch() {
    const repo = draft.repo.trim();
    if (!repo) return;
    const known = repos.find((item) => item.html_url === repo)?.default_branch;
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

  const identified = draft.name !== "" && sourceReady(draft) && !errors.name;
  const canProceed = step === 1 ? identified : !errors.port;
  const message = !complete
    ? Object.keys(errors).length > 0
      ? "Corrigez les champs signalés pour voir le contrat."
      : "Indiquez un nom et une origine pour voir le contrat."
    : !check
      ? "Vérification…"
      : check.state === "ok"
        ? "Le contrat peut être créé."
        : check.state === "error"
          ? "Le contrat est refusé."
          : "La vérification n’a pas abouti.";

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (step < 3) {
            if (canProceed) setStep(step + 1);
          } else create(true);
        }}
        className={`min-w-0 self-start p-6 ${panel}`}
      >
        <div className="mb-6 flex items-center gap-2">
          {STEPS.map((title, index) => {
            const number = index + 1;
            return (
              <button
                key={title}
                type="button"
                aria-label={`Étape ${number} : ${title}`}
                aria-current={number === step ? "step" : undefined}
                disabled={number > 1 && !identified}
                onClick={() => setStep(number)}
                className={`h-8 w-8 cursor-pointer rounded-full text-sm font-semibold transition-colors disabled:cursor-not-allowed ${
                  number === step
                    ? "bg-[var(--color-accent)] text-white"
                    : number < step
                      ? "bg-[var(--color-accent)]/20 text-[var(--color-accent)]"
                      : "bg-[var(--color-border)] text-[var(--color-text-muted)]"
                }`}
              >
                {number}
              </button>
            );
          })}
          <span className="ml-2 text-sm text-[var(--color-text-muted)]">{STEPS[step - 1]}</span>
        </div>

        {step === 1 && (
          <div className="space-y-4">
            {input("name", "Nom", { help: NAME_HELP, required: true, placeholder: "mon-app" })}
            <Choice label="Origine" options={SOURCES} value={draft.sourceType} onChange={(value) => set("sourceType", value)} />
            <Choice
              label="Profil"
              options={PROFILES}
              value={draft.profile}
              onChange={(value) => set("profile", value)}
              help="Nginx : écoute sur le port 80 et dispose des dossiers temporaires dont Nginx a besoin."
            />
            {git ? (
              <>
                {input("repo", "Adresse du dépôt", {
                  placeholder: "https://github.com/mon-org/mon-app",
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
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {input("ref", "Branche ou tag")}
                  {input("dockerfile", "Dockerfile")}
                </div>
                {input("context", "Dossier de construction", { help: "Un point désigne la racine du dépôt." })}
                {input("registry", "Registre où publier l’image", { placeholder: "ghcr.io/mon-org", required: true })}
              </>
            ) : (
              input("image", "Image", { placeholder: "ghcr.io/mon-org/mon-app:1.0", required: true })
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            {input("port", "Port de l’application", {
              placeholder: draft.profile === "nginx" ? "80" : "8080",
              inputMode: "numeric",
            })}
            {input("host", "Nom d’hôte", { placeholder: `${draft.name || "application"}.${domain}` })}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            {input("replicas", "Instances", { inputMode: "numeric" })}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {input("cpuRequest", "CPU réservé")}
              {input("cpuLimit", "CPU maximum")}
              {input("memoryRequest", "Mémoire réservée")}
              {input("memoryLimit", "Mémoire maximum")}
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400 [overflow-wrap:anywhere]"
          >
            {error}
          </div>
        )}

        <div className="mt-6 flex flex-wrap justify-between gap-3">
          {step > 1 ? (
            <button type="button" onClick={() => setStep(step - 1)} className={secondaryButton}>
              Retour
            </button>
          ) : (
            <div />
          )}
          {step < 3 ? (
            <button key="next" type="submit" disabled={!canProceed} className={primaryButton}>
              Suivant
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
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
              <button key="create" type="submit" disabled={check?.state !== "ok" || submitting} className={primaryButton}>
                {submitting ? "Création…" : "Créer et déployer"}
              </button>
            </div>
          )}
        </div>
      </form>

      <ContractPreview
        yaml={check?.yaml ?? ""}
        valid={!complete || !check ? null : check.state === "ok"}
        message={message}
        errors={check?.errors ?? []}
      />
    </div>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  help,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  help?: string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 block text-sm text-[var(--color-text-muted)]">{label}</legend>
      <div className="flex gap-3">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={`flex-1 cursor-pointer rounded-lg border px-4 py-2 text-sm font-medium transition-colors ${
              value === option.value
                ? "border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:border-[var(--color-text-muted)]"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
      {help && <p className="mt-1 text-xs text-[var(--color-text-muted)]">{help}</p>}
    </fieldset>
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
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm text-[var(--color-text-muted)]">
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
        className={`w-full rounded-lg border bg-[var(--color-bg)] px-3 py-2 text-sm text-[var(--color-text)] transition-colors placeholder:text-[var(--color-text-faint)] focus:border-[var(--color-accent)] focus:outline-none ${
          error ? "border-red-500/50" : "border-[var(--color-border)]"
        }`}
        {...input}
      />
      {note && (
        <p id={`${id}-note`} className={`mt-1 text-xs ${error ? "text-red-400" : "text-[var(--color-text-muted)]"}`}>
          {note}
        </p>
      )}
    </div>
  );
}
