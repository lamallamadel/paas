"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface FormData {
  name: string;
  profile: "default" | "nginx";
  image: string;
  port: string;
  host: string;
}

export function CreateAppForm() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<FormData>({
    name: "",
    profile: "default",
    image: "nginx:1.27",
    port: "",
    host: "",
  });

  const update = (key: keyof FormData, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setError(null);
  };

  const defaultPort = form.profile === "nginx" ? "80" : "8080";
  const effectivePort = form.port || defaultPort;
  const effectiveHost = form.host || (form.name ? `${form.name}.dev.local` : "");

  const previewYaml = `name: ${form.name || "<app-name>"}
namespace: project-${form.name || "<app-name>"}
scope: project
image: ${form.image || "nginx:1.27"}
replicas: 1
port: ${effectivePort}
healthPath: /
service:
  port: ${effectivePort}
ingress:
  host: ${effectiveHost || "<app-name>.dev.local"}
  className: traefik`;

  const isValidName = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(form.name);
  const canProceed = step === 1 ? form.name.length > 0 && isValidName : true;

  const handleCreate = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/apps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          profile: form.profile,
          image: form.image || undefined,
          port: form.port || undefined,
          host: form.host || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to create app");
        return;
      }
      router.push(`/apps/${form.name}`);
    } catch {
      setError("Network error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Form */}
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
        <div className="flex items-center gap-2 mb-6">
          {[1, 2].map((s) => (
            <button
              key={s}
              onClick={() => setStep(s)}
              className={`w-8 h-8 rounded-full text-sm font-semibold transition-colors ${
                s === step
                  ? "bg-[var(--color-accent)] text-white"
                  : s < step
                  ? "bg-[var(--color-accent)]/20 text-[var(--color-accent)]"
                  : "bg-[var(--color-border)] text-[var(--color-text-muted)]"
              }`}
            >
              {s}
            </button>
          ))}
          <span className="text-sm text-[var(--color-text-muted)] ml-2">
            {step === 1 ? "Identity" : "Network"}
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
            <Field
              label="Image"
              value={form.image}
              onChange={(v) => update("image", v)}
              placeholder="nginx:1.27"
            />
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

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-400">
            {error}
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

          {step < 2 ? (
            <button
              onClick={() => setStep(step + 1)}
              disabled={!canProceed}
              className="px-4 py-2 text-sm rounded-lg bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Next
            </button>
          ) : (
            <button
              onClick={handleCreate}
              disabled={loading || !form.name}
              className="px-4 py-2 text-sm rounded-lg bg-[var(--color-accent)] text-white hover:bg-[var(--color-accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center gap-2"
            >
              {loading && (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              )}
              Create App
            </button>
          )}
        </div>
      </div>

      {/* Live YAML preview */}
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-[var(--color-border)]">
          <h3 className="text-sm font-semibold text-[var(--color-text-muted)]">
            Contract Preview
          </h3>
        </div>
        <pre className="flex-1 p-4 text-sm font-mono leading-relaxed text-[var(--color-text)] overflow-auto whitespace-pre">
          {previewYaml}
        </pre>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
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
        placeholder={placeholder}
        className={`w-full px-3 py-2 rounded-lg bg-[var(--color-bg)] border text-sm text-[var(--color-text)] placeholder-[var(--color-text-muted)]/50 focus:outline-none focus:border-[var(--color-accent)] transition-colors ${
          error ? "border-red-500/50" : "border-[var(--color-border)]"
        }`}
      />
      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
    </div>
  );
}
