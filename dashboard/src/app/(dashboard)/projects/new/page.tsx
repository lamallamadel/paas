"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  extractOperationSummary,
  isPendingOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";
import { OperationSummary } from "@/components/operation-summary";

export default function CreateProjectPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastOperation, setLastOperation] = useState<OperationSummaryInfo | null>(null);

  const nameValid = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(name);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!nameValid) return;

    setSubmitting(true);
    setError(null);
    setLastOperation(null);

    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });

      const data = await response.json();
      const operation = extractOperationSummary(data);

      if (!response.ok) {
        throw new Error(data.error || "Failed to create project");
      }

      if (operation && isPendingOperation(operation)) {
        setLastOperation(operation);
        return;
      }

      router.push(`/projects/${name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Create Project</h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Creates a project.yaml contract with default quotas and network
          policies.
        </p>
      </div>

      <OperationSummary
        operation={lastOperation}
        action="create-project"
        target={name}
        requesting={submitting}
        error={error}
        onSucceeded={() => router.push(`/projects/${name}`)}
        onFailed={(operation) => {
          setError(operation.error || operation.operationSummary || "Failed to create project");
        }}
      />

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="project-name"
            className="block text-sm font-medium mb-1"
          >
            Project name
          </label>
          <input
            id="project-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value.toLowerCase())}
            placeholder="my-project"
            className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm focus:border-[var(--color-accent)] focus:outline-none"
            required
            pattern="^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$"
          />
          <p className="mt-1 text-xs text-[var(--color-text-muted)]">
            Lowercase letters, digits, and dashes. Must start and end with
            alphanumeric.
          </p>
        </div>

        <button
          type="submit"
          disabled={!nameValid || submitting}
          className="w-full rounded-lg bg-[var(--color-accent)] px-4 py-2 text-sm font-medium text-[var(--color-text-inverse)] hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {submitting ? "Creating..." : "Create Project"}
        </button>
      </form>
    </div>
  );
}
