"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { Plus } from "lucide-react";
import { canPerformAction } from "@/lib/permissions";
import {
  extractOperationSummary,
  isPendingOperation,
  type OperationSummaryInfo,
} from "@/lib/operation-result";
import { primaryButton, secondaryButton, SERVICES } from "./detail";
import { Dialog } from "./dialog";
import { OperationSummary } from "./operation-summary";

const SIZES = [
  { value: "small", label: "Petite", description: "Jusqu’à 0,5 CPU et 512 Mi" },
  { value: "medium", label: "Moyenne", description: "Jusqu’à 1 CPU et 1 Gi" },
  { value: "large", label: "Grande", description: "Jusqu’à 2 CPU et 2 Gi" },
];

/** Services that run outside the project, and what it gets there. The others get their own instance. */
export const HOSTED: Record<string, string> = {
  keycloak: "Le projet reçoit son propre realm sur le Keycloak de la plateforme.",
  s3: "Le projet reçoit son propre bucket chez OVHcloud, avec ses clés d’accès. Les autres projets n’y ont pas accès. Ces fichiers ne sont pas dans les sauvegardes : OVHcloud garde 30 jours ceux qui sont supprimés ou remplacés.",
};

/** What the project asks for, with the mode that the service allows. */
export function creationOptions(service: string, size = "small") {
  return service in HOSTED ? { mode: "shared", options: [] } : { mode: "dedicated", options: [`--preset=${size}`] };
}

export function AddServiceButton({
  projectName,
  existingServices,
  onAdded,
}: {
  projectName: string;
  existingServices: string[];
  onAdded: () => void;
}) {
  const { data: session } = useSession();
  const [open, setOpen] = useState(false);
  const [service, setService] = useState("");
  const [size, setSize] = useState("small");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [operation, setOperation] = useState<OperationSummaryInfo | null>(null);

  const available = Object.entries(SERVICES)
    .filter(([name]) => !existingServices.includes(name))
    .map(([value, { label, description }]) => ({ value, label, description }));
  const { mode } = creationOptions(service);

  if (!canPerformAction("service:add", session?.roles) || available.length === 0) return null;

  function close() {
    setOpen(false);
    setService("");
    setSize("small");
    setError(null);
    setOperation(null);
  }

  function done() {
    close();
    onAdded();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setOperation(null);
    try {
      const response = await fetch(`/api/projects/${projectName}/services`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceType: service,
          ...creationOptions(service, size),
        }),
      });
      const data = await response.json();
      if (!data.success) throw new Error(data.error);
      const accepted = extractOperationSummary(data);
      if (isPendingOperation(accepted)) setOperation(accepted);
      else done();
    } catch (err) {
      setError((err instanceof Error && err.message) || "Le service n’a pas pu être ajouté.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={primaryButton}>
        <Plus aria-hidden="true" size={16} />
        Ajouter un service
      </button>
      <Dialog open={open} title="Ajouter un service" onClose={close}>
        <form onSubmit={submit} className="mt-5 space-y-6">
          <Choices legend="Service" name="service" options={available} value={service} onChange={setService} />
          {service && (
            <p className="text-sm text-[var(--color-text-muted)]">
              {HOSTED[service] ?? "Le projet reçoit sa propre instance, avec son stockage. Les autres projets n’y ont pas accès."}
            </p>
          )}
          {service && mode === "dedicated" && (
            <Choices legend="Taille" name="size" columns="sm:grid-cols-3" options={SIZES} value={size} onChange={setSize} />
          )}
          <OperationSummary
            operation={operation}
            action="add-service"
            target={SERVICES[service]?.label}
            requesting={submitting}
            error={error}
            onSucceeded={done}
            onFailed={setOperation}
          />
          <div className="flex justify-end gap-3">
            <button type="button" onClick={close} className={secondaryButton}>
              Annuler
            </button>
            <button
              type="submit"
              disabled={!service || submitting || isPendingOperation(operation)}
              className={primaryButton}
            >
              {submitting ? "Envoi…" : "Ajouter"}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

function Choices({
  legend,
  name,
  options,
  value,
  onChange,
  columns = "",
}: {
  legend: string;
  name: string;
  columns?: string;
  options: Array<{ value: string; label: string; description: string }>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset>
      <legend className="pb-2 text-sm font-medium">{legend}</legend>
      <div className={`grid rounded-lg border border-[var(--color-border)] py-1 ${columns}`}>
        {options.map((option) => (
          <label key={option.value} className="flex min-h-11 cursor-pointer items-start gap-3 px-4 py-2.5 text-sm">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-primary)]"
            />
            <span>
              <span className="block font-medium">{option.label}</span>
              <span className="block text-[var(--color-text-muted)]">{option.description}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
