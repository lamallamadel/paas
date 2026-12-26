"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  extractOperationSummary,
  isPendingOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";
import { OperationSummary } from "./operation-summary";

const SERVICE_CATALOG = [
  {
    type: "postgres",
    label: "PostgreSQL",
    icon: "DB",
    category: "Database",
    description: "Relational database with ACID compliance",
  },
  {
    type: "redis",
    label: "Redis",
    icon: "CA",
    category: "Cache",
    description: "In-memory key-value store for caching and sessions",
  },
  {
    type: "minio",
    label: "MinIO",
    icon: "S3",
    category: "Storage",
    description: "S3-compatible object storage",
  },
  {
    type: "nats",
    label: "NATS",
    icon: "MQ",
    category: "Messaging",
    description: "Lightweight messaging and event streaming",
  },
  {
    type: "keycloak",
    label: "Keycloak",
    icon: "KC",
    category: "Auth",
    description: "Identity and access management",
  },
];

const PRESETS = [
  { value: "small", label: "Small", cpu: "100m / 500m", memory: "128Mi / 512Mi" },
  { value: "medium", label: "Medium", cpu: "250m / 1000m", memory: "256Mi / 1Gi" },
  { value: "large", label: "Large", cpu: "500m / 2000m", memory: "512Mi / 2Gi" },
];

export function AddServiceButton({
  projectName,
  existingServices,
}: {
  projectName: string;
  existingServices: string[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"select" | "configure" | "confirm">("select");
  const [selected, setSelected] = useState<string>("");
  const [mode, setMode] = useState<"shared" | "dedicated">("dedicated");
  const [preset, setPreset] = useState("small");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastOperation, setLastOperation] = useState<OperationSummaryInfo | null>(null);

  const available = SERVICE_CATALOG.filter(
    (s) => !existingServices.includes(s.type)
  );
  const selectedSvc = SERVICE_CATALOG.find((s) => s.type === selected);

  function reset() {
    setStep("select");
    setSelected("");
    setMode("dedicated");
    setPreset("small");
    setError(null);
    setLastOperation(null);
  }

  async function handleSubmit() {
    setSubmitting(true);
    setError(null);
    try {
      const options = mode === "dedicated" ? [`--preset=${preset}`] : [];
      const res = await fetch(`/api/projects/${projectName}/services`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serviceType: selected, mode, options }),
      });
      const data = await res.json();
      const operation = extractOperationSummary(data);
      if (!data.success) throw new Error(data.error);

      if (operation && isPendingOperation(operation)) {
        setLastOperation(operation);
        return;
      }

      setOpen(false);
      reset();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add service");
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        disabled={available.length === 0}
        className="rounded-md bg-[var(--color-accent)] px-3 py-1.5 text-sm font-medium text-[var(--color-text-inverse)] hover:opacity-90 disabled:opacity-40"
      >
        + Add Service
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="w-full max-w-lg rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] shadow-xl">
        {/* Header */}
        <div className="border-b border-[var(--color-border)] px-6 py-4">
          <h3 className="text-lg font-semibold">Add Service</h3>
          <p className="mt-0.5 text-sm text-[var(--color-text-muted)]">
            {step === "select" && "Choose a service to add to your project"}
            {step === "configure" && `Configure ${selectedSvc?.label}`}
            {step === "confirm" && "Review and confirm"}
          </p>
        </div>

        <div className="p-6">
          {/* Step 1: Select */}
          {step === "select" && (
            <div className="grid gap-3 sm:grid-cols-2">
              {available.map((svc) => (
                <button
                  key={svc.type}
                  onClick={() => {
                    setSelected(svc.type);
                    setStep("configure");
                  }}
                  className="group flex items-start gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-3 text-left hover:border-[var(--color-accent)]/40 transition-colors"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--color-accent)]/10 text-xs font-bold text-[var(--color-accent)]">
                    {svc.icon}
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold group-hover:text-[var(--color-accent)]">
                        {svc.label}
                      </span>
                      <span className="text-[10px] text-[var(--color-text-faint)] uppercase">
                        {svc.category}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                      {svc.description}
                    </p>
                  </div>
                </button>
              ))}
              {available.length === 0 && (
                <p className="col-span-2 text-center text-sm text-[var(--color-text-muted)]">
                  All services are already configured.
                </p>
              )}
            </div>
          )}

          {/* Step 2: Configure */}
          {step === "configure" && selectedSvc && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-lg bg-[var(--color-bg)] p-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--color-accent)]/10 text-xs font-bold text-[var(--color-accent)]">
                  {selectedSvc.icon}
                </span>
                <div>
                  <span className="font-semibold">{selectedSvc.label}</span>
                  <span className="ml-2 text-xs text-[var(--color-text-faint)]">{selectedSvc.category}</span>
                </div>
              </div>

              {/* Mode */}
              <div>
                <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-2">Mode</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => setMode("dedicated")}
                    className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                      mode === "dedicated"
                        ? "border-[var(--color-accent)] bg-[var(--color-accent)]/5"
                        : "border-[var(--color-border)] bg-[var(--color-bg)]"
                    }`}
                  >
                    <span className="font-medium">Dedicated</span>
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                      Own instance with isolated storage
                    </p>
                  </button>
                  <button
                    onClick={() => setMode("shared")}
                    className={`rounded-lg border p-3 text-left text-sm transition-colors ${
                      mode === "shared"
                        ? "border-[var(--color-accent)] bg-[var(--color-accent)]/5"
                        : "border-[var(--color-border)] bg-[var(--color-bg)]"
                    }`}
                  >
                    <span className="font-medium">Shared</span>
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                      Use platform-shared instance
                    </p>
                  </button>
                </div>
              </div>

              {/* Preset (dedicated only) */}
              {mode === "dedicated" && selected !== "keycloak" && (
                <div>
                  <label className="block text-xs font-medium text-[var(--color-text-muted)] mb-2">
                    Resource Preset
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {PRESETS.map((p) => (
                      <button
                        key={p.value}
                        onClick={() => setPreset(p.value)}
                        className={`rounded-lg border p-2.5 text-center text-sm transition-colors ${
                          preset === p.value
                            ? "border-[var(--color-accent)] bg-[var(--color-accent)]/5"
                            : "border-[var(--color-border)] bg-[var(--color-bg)]"
                        }`}
                      >
                        <span className="font-medium">{p.label}</span>
                        <p className="mt-0.5 text-[10px] text-[var(--color-text-faint)]">
                          CPU: {p.cpu}
                        </p>
                        <p className="text-[10px] text-[var(--color-text-faint)]">
                          Mem: {p.memory}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 3: Confirm */}
          {step === "confirm" && selectedSvc && (
            <div className="space-y-3">
              <div className="rounded-lg bg-[var(--color-bg)] p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-[var(--color-text-muted)]">Service</span>
                  <span className="font-medium">{selectedSvc.label}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--color-text-muted)]">Mode</span>
                  <span className="font-medium capitalize">{mode}</span>
                </div>
                {mode === "dedicated" && (
                  <div className="flex justify-between">
                    <span className="text-[var(--color-text-muted)]">Resources</span>
                    <span className="font-medium capitalize">{preset}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[var(--color-text-muted)]">Project</span>
                  <span className="font-medium">{projectName}</span>
                </div>
              </div>
              <OperationSummary
                operation={lastOperation}
                action="add-service"
                target={selectedSvc?.label || selected}
                requesting={submitting}
                error={error}
                onSucceeded={() => {
                  setOpen(false);
                  reset();
                  router.refresh();
                }}
                onFailed={(operation) => {
                  setError(operation.error || operation.operationSummary || "Failed to add service");
                }}
              />

      {error && (
                <p className="text-sm text-red-400">{error}</p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-[var(--color-border)] px-6 py-4 flex justify-between">
          <button
            onClick={() => {
              if (step === "select") {
                setOpen(false);
                reset();
              } else if (step === "configure") {
                setStep("select");
              } else {
                setStep("configure");
              }
            }}
            className="rounded-md border border-[var(--color-border)] px-3 py-1.5 text-sm"
          >
            {step === "select" ? "Cancel" : "Back"}
          </button>
          {step === "configure" && (
            <button
              onClick={() => setStep("confirm")}
              className="rounded-md bg-[var(--color-accent)] px-4 py-1.5 text-sm font-medium text-[var(--color-text-inverse)] hover:opacity-90"
            >
              Review
            </button>
          )}
          {step === "confirm" && (
            <button
              onClick={handleSubmit}
              disabled={submitting}
              className="rounded-md bg-[var(--color-accent)] px-4 py-1.5 text-sm font-medium text-[var(--color-text-inverse)] hover:opacity-90 disabled:opacity-50"
            >
              {submitting ? "Adding..." : "Add Service"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
