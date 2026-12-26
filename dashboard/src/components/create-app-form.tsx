"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { type SourceType } from "@/lib/contract-draft";
import { ContractPreview } from "./contract-preview";
import { useToast } from "./toast-provider";

interface GitHubRepo {
  full_name: string;
  html_url: string;
  default_branch: string;
  private: boolean;
  description: string | null;
}

interface FormData {
  name: string;
  profile: "default" | "nginx";
  sourceType: SourceType;
  image: string;
  repo: string;
  ref: string;
  dockerfile: string;
  context: string;
  registry: string;
  port: string;
  host: string;
  replicas: string;
  cpuRequest: string;
  cpuLimit: string;
  memoryRequest: string;
  memoryLimit: string;
}

export function CreateAppForm({ projectName }: { projectName?: string } = {}) {
  const router = useRouter();
  const { pushToast } = useToast();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [isValid, setIsValid] = useState<boolean | null>(null);
  const [previewYaml, setPreviewYaml] = useState("");
  const [form, setForm] = useState<FormData>({
    name: "",
    profile: "default",
    sourceType: "image",
    image: "nginx:1.27",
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
  });

  const [githubRepos, setGithubRepos] = useState<GitHubRepo[]>([]);
  const [githubConfigured, setGithubConfigured] = useState(false);
  const [githubLoading, setGithubLoading] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);
  const [repoMode, setRepoMode] = useState<"select" | "manual">("select");
  const [repoSearch, setRepoSearch] = useState("");
  const [detectingBranch, setDetectingBranch] = useState(false);

  useEffect(() => {
    let active = true;
    setGithubLoading(true);
    setGithubError(null);
    fetch("/api/github/repos")
      .then((r) => {
        if (!r.ok) {
          return r.json().then((data) => {
            throw new Error(data.error || `GitHub API error (${r.status})`);
          });
        }
        return r.json();
      })
      .then((data) => {
        if (!active) return;
        setGithubRepos(data.repos ?? []);
        setGithubConfigured(Boolean(data.configured));
        if (!data.configured) setRepoMode("manual");
      })
      .catch((err) => {
        if (!active) return;
        setGithubError(err instanceof Error ? err.message : "Failed to fetch repositories");
        setRepoMode("manual");
      })
      .finally(() => {
        if (active) setGithubLoading(false);
      });
    return () => { active = false; };
  }, []);

  const detectBranch = useCallback(async (repoUrl: string) => {
    if (!repoUrl) return;
    setDetectingBranch(true);
    try {
      const res = await fetch(`/api/github/branch?repo=${encodeURIComponent(repoUrl)}`);
      const data = await res.json();
      if (data.default_branch) {
        setForm((prev) => ({ ...prev, ref: data.default_branch }));
      }
    } catch {
      // keep current ref value
    } finally {
      setDetectingBranch(false);
    }
  }, []);

  const filteredRepos = useMemo(() => {
    if (!repoSearch) return githubRepos;
    const q = repoSearch.toLowerCase();
    return githubRepos.filter((r) => r.full_name.toLowerCase().includes(q));
  }, [githubRepos, repoSearch]);

  const update = (key: keyof FormData, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setError(null);
    setWarning(null);
  };

  const defaultPort = form.profile === "nginx" ? "80" : "8080";

  const isValidName = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(form.name);
  const hasValidSource =
    form.sourceType === "image"
      ? form.image.trim().length > 0
      : form.sourceType === "git"
      ? form.repo.trim().length > 0 && form.registry.trim().length > 0
      : false;
  const canCreate =
    form.name.trim().length > 0 &&
    isValidName &&
    hasValidSource &&
    Boolean(form.port || defaultPort) &&
    Boolean(form.replicas) &&
    isValid !== false;
  const canProceed =
    step === 1
      ? form.name.trim().length > 0 && isValidName && hasValidSource
      : step === 2
      ? Boolean(form.port || defaultPort)
      : Boolean(form.replicas);

  useEffect(() => {
    if (!form.name || !isValidName) {
      setIsValid(null);
      setValidationErrors([]);
      setPreviewYaml("");
      return;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/contracts/validate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        });
        const data = await response.json();
        if (!active) {
          return;
        }
        setIsValid(Boolean(data.valid));
        setValidationErrors(data.errors ?? []);
        setPreviewYaml(typeof data.yaml === "string" ? data.yaml : "");
      } catch {
        if (active) {
          setIsValid(false);
          setValidationErrors(["Unable to validate draft contract"]);
          setPreviewYaml("");
        }
      }
    }, 400);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [form, isValidName]);

  const handleCreate = async (deploy: boolean) => {
    setError(null);
    setWarning(null);

    if (!canCreate) {
      const message = "Complete the required creation fields before submitting.";
      setError(message);
      pushToast({
        kind: "error",
        title: "Creation blocked",
        description: message,
      });
      return;
    }

    if (form.sourceType === "git" && !deploy) {
      const message = "Git sources must be created through Create & Deploy.";
      setError(message);
      pushToast({
        kind: "error",
        title: "Creation blocked",
        description: message,
      });
      return;
    }

    setLoading(true);
    try {
      const apiUrl = projectName
        ? `/api/projects/${projectName}/apps`
        : "/api/apps";
      const res = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          profile: form.profile,
          sourceType: form.sourceType,
          image: form.sourceType === "image" ? form.image || undefined : undefined,
          repo: form.sourceType === "git" ? form.repo || undefined : undefined,
          ref: form.sourceType === "git" ? form.ref || undefined : undefined,
          dockerfile: form.sourceType === "git" ? form.dockerfile || undefined : undefined,
          context: form.sourceType === "git" ? form.context || undefined : undefined,
          registry: form.sourceType === "git" ? form.registry || undefined : undefined,
          port: form.port || undefined,
          host: form.host || undefined,
          replicas: form.replicas || undefined,
          cpuRequest: form.cpuRequest || undefined,
          cpuLimit: form.cpuLimit || undefined,
          memoryRequest: form.memoryRequest || undefined,
          memoryLimit: form.memoryLimit || undefined,
          deploy,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to create app");
        pushToast({
          kind: "error",
          title: "Creation failed",
          description: data.error || "Failed to create app",
        });
        return;
      }
      // Cache deploy output for the Deployments > Build Output tab
      if (deploy && data.output) {
        sessionStorage.setItem(`deploy-output:${form.name}`, data.output);
      }

      if (data.warning) {
        setWarning(data.warning);
        pushToast({
          kind: "warning",
          title: "App created with warning",
          description: data.warning,
        });
      } else {
        pushToast({
          kind: "success",
          title: deploy ? "App created and deploy started" : "App created",
          description: form.name,
        });
      }
      const basePath = projectName
        ? `/projects/${projectName}/apps/${form.name}`
        : "/projects";
      const redirectUrl = deploy ? `${basePath}/deployments` : basePath;
      router.push(redirectUrl);
      router.refresh();
    } catch {
      setError("Network error");
      pushToast({
        kind: "error",
        title: "Network error",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Form */}
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
        <div className="flex items-center gap-2 mb-6">
          {[1, 2, 3].map((s) => (
            <button
              key={s}
              onClick={() => setStep(s)}
              className={`w-8 h-8 rounded-full text-sm font-semibold transition-colors ${
                s === step
                  ? "bg-[var(--color-accent)] text-[var(--color-text-inverse)]"
                  : s < step
                  ? "bg-[var(--color-accent)]/20 text-[var(--color-accent)]"
                  : "bg-[var(--color-border)] text-[var(--color-text-muted)]"
              }`}
            >
              {s}
            </button>
          ))}
          <span className="text-sm text-[var(--color-text-muted)] ml-2">
            {step === 1 ? "Identity" : step === 2 ? "Network" : "Resources"}
          </span>
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <Field
              label="App Name"
              value={form.name}
              onChange={(v) => update("name", v)}
              placeholder="my-new-app"
              error={
                form.name.length > 0 && !isValidName
                  ? "Lowercase letters, digits, dashes only"
                  : undefined
              }
            />
            <div>
              <label className="block text-sm text-[var(--color-text-muted)] mb-2">
                Source Type
              </label>
              <div className="flex gap-3">
                {(["image", "git", "local"] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => update("sourceType", s)}
                    className={`flex-1 px-4 py-2 rounded-lg border text-sm font-medium transition-colors ${
                      form.sourceType === s
                        ? "border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                        : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:border-[var(--color-text-muted)]"
                    }`}
                  >
                    {s === "image" ? "Image" : s === "git" ? "Git Repo" : "Local"}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-sm text-[var(--color-text-muted)] mb-2">
                Profile
              </label>
              <div className="flex gap-3">
                {(["default", "nginx"] as const).map((p) => (
                  <button
                    key={p}
                    onClick={() => update("profile", p)}
                    className={`flex-1 px-4 py-2 rounded-lg border text-sm font-medium transition-colors ${
                      form.profile === p
                        ? "border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                        : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:border-[var(--color-text-muted)]"
                    }`}
                  >
                    {p.charAt(0).toUpperCase() + p.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            {form.sourceType === "image" && (
              <Field
                label="Image"
                value={form.image}
                onChange={(v) => update("image", v)}
                placeholder="nginx:1.27"
              />
            )}
            {form.sourceType === "git" && (
              <div className="space-y-4">
                {githubError && (
                  <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-sm text-amber-300">
                    GitHub integration unavailable: {githubError}.
                    <span className="block mt-1 text-xs text-[var(--color-text-muted)]">
                      You can still enter a repository URL manually below. Check that the GITHUB_TOKEN secret is valid and synced.
                    </span>
                  </div>
                )}
                {githubConfigured && (
                  <div className="flex gap-2">
                    {(["select", "manual"] as const).map((m) => (
                      <button
                        key={m}
                        onClick={() => setRepoMode(m)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                          repoMode === m
                            ? "border-[var(--color-accent)] bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                            : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:border-[var(--color-text-muted)]"
                        }`}
                      >
                        {m === "select" ? "Select from GitHub" : "Enter URL manually"}
                      </button>
                    ))}
                  </div>
                )}

                {repoMode === "select" && githubConfigured ? (
                  <div>
                    <label className="block text-sm text-[var(--color-text-muted)] mb-1.5">
                      Repository
                    </label>
                    <input
                      type="text"
                      value={repoSearch}
                      onChange={(e) => setRepoSearch(e.target.value)}
                      placeholder={githubLoading ? "Loading repos…" : "Search repositories…"}
                      className="w-full px-3 py-2 rounded-lg bg-[var(--color-bg)] border border-[var(--color-border)] text-sm text-[var(--color-text)] placeholder-[var(--color-text-muted)]/50 focus:outline-none focus:border-[var(--color-accent)] transition-colors"
                    />
                    <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)]">
                      {filteredRepos.length === 0 && !githubLoading && (
                        <div className="px-3 py-2 text-xs text-[var(--color-text-muted)]">
                          No repos found
                        </div>
                      )}
                      {filteredRepos.map((r) => (
                        <button
                          key={r.full_name}
                          onClick={() => {
                            update("repo", r.html_url);
                            update("ref", r.default_branch);
                            setRepoSearch(r.full_name);
                          }}
                          className={`w-full text-left px-3 py-2 text-sm hover:bg-[var(--color-surface-hover)] transition-colors flex items-center justify-between ${
                            form.repo === r.html_url
                              ? "bg-[var(--color-accent)]/10 text-[var(--color-accent)]"
                              : "text-[var(--color-text)]"
                          }`}
                        >
                          <span className="truncate">{r.full_name}</span>
                          <span className="text-xs text-[var(--color-text-muted)] ml-2 shrink-0">
                            {r.private ? "private" : "public"} · {r.default_branch}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <Field
                    label="Repository URL"
                    value={form.repo}
                    onChange={(v) => update("repo", v)}
                    onBlur={() => detectBranch(form.repo)}
                    placeholder="https://github.com/user/app.git"
                  />
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label={detectingBranch ? "Branch / Ref (detecting…)" : "Branch / Ref"}
                    value={form.ref}
                    onChange={(v) => update("ref", v)}
                    placeholder="main"
                  />
                  <Field
                    label="Dockerfile"
                    value={form.dockerfile}
                    onChange={(v) => update("dockerfile", v)}
                    placeholder="Dockerfile"
                  />
                </div>
                <Field
                  label="Registry"
                  value={form.registry}
                  onChange={(v) => update("registry", v)}
                  placeholder="ghcr.io/your-org"
                />
              </div>
            )}
            {form.sourceType === "local" && (
              <div className="p-3 rounded-lg bg-[var(--color-surface-hover)] border border-[var(--color-border)] text-sm text-[var(--color-text-muted)]">
                Local builds are CLI-only. Use:{" "}
                <code className="text-[var(--color-text)] bg-[var(--color-bg)] px-1.5 py-0.5 rounded text-xs">
                  paas.sh create --source local ...
                </code>
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <Field
              label="Port"
              value={form.port}
              onChange={(v) => update("port", v)}
              placeholder={defaultPort}
              type="number"
            />
            <Field
              label="Host"
              value={form.host}
              onChange={(v) => update("host", v)}
              placeholder={`${form.name || "app"}.dev.local`}
            />
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <Field
              label="Replicas"
              value={form.replicas}
              onChange={(v) => update("replicas", v)}
              placeholder="1"
              type="number"
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="CPU Request"
                value={form.cpuRequest}
                onChange={(v) => update("cpuRequest", v)}
                placeholder="100m"
              />
              <Field
                label="CPU Limit"
                value={form.cpuLimit}
                onChange={(v) => update("cpuLimit", v)}
                placeholder="500m"
              />
              <Field
                label="Memory Request"
                value={form.memoryRequest}
                onChange={(v) => update("memoryRequest", v)}
                placeholder="128Mi"
              />
              <Field
                label="Memory Limit"
                value={form.memoryLimit}
                onChange={(v) => update("memoryLimit", v)}
                placeholder="512Mi"
              />
            </div>
          </div>
        )}

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-400">
            {error}
          </div>
        )}

        {warning && (
          <div className="mt-4 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-sm text-amber-300">
            {warning}
          </div>
        )}

        <div className="flex justify-between mt-6">
          {step > 1 ? (
            <button
              onClick={() => setStep(step - 1)}
              className="px-4 py-2 text-sm rounded-lg border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors"
            >
              Back
            </button>
          ) : (
            <div />
          )}

          {step < 3 ? (
            <button
              onClick={() => setStep(step + 1)}
              disabled={!canProceed}
              className="px-4 py-2 text-sm rounded-lg bg-[var(--color-accent)] text-[var(--color-text-inverse)] hover:bg-[var(--color-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Next
            </button>
          ) : (
            <div className="flex gap-2">
              <button
                onClick={() => handleCreate(false)}
                disabled={loading || !canCreate || form.sourceType === "git"}
                className="px-4 py-2 text-sm rounded-lg border border-[var(--color-border)] text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                Create only
              </button>
              <button
                onClick={() => handleCreate(true)}
                disabled={loading || !canCreate}
                className="px-4 py-2 text-sm rounded-lg bg-[var(--color-accent)] text-[var(--color-text-inverse)] hover:bg-[var(--color-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
              >
                {loading && (
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                Create & Deploy
              </button>
            </div>
          )}
        </div>
      </div>

      <ContractPreview
        yaml={previewYaml}
        valid={isValid}
        errors={validationErrors}
      />
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  onBlur,
  placeholder,
  type = "text",
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  type?: string;
  error?: string;
}) {
  return (
    <div>
      <label className="block text-sm text-[var(--color-text-muted)] mb-1.5">
        {label}
      </label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        className={`w-full px-3 py-2 rounded-lg bg-[var(--color-bg)] border text-sm text-[var(--color-text)] placeholder-[var(--color-text-muted)]/50 focus:outline-none focus:border-[var(--color-accent)] transition-colors ${
          error ? "border-red-500/50" : "border-[var(--color-border)]"
        }`}
      />
      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
    </div>
  );
}
