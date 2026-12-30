"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { Plus } from "lucide-react";
import { canPerformAction } from "@/lib/permissions";
import { extractOperationSummary, isPendingOperation, type OperationSummaryInfo } from "@/lib/operation-result";
import { primaryButton, secondaryButton, SERVICE_MODES, SERVICES } from "./detail";
import { Dialog } from "./dialog";
import { OperationSummary } from "./operation-summary";

const SIZES = [
  { value: "small", label: "Petite", cpu: "0,5 CPU max.", memory: "512 Mi max." },
  { value: "medium", label: "Moyenne", cpu: "1 CPU max.", memory: "1 Gi max." },
  { value: "large", label: "Grande", cpu: "2 CPU max.", memory: "2 Gi max." },
];

/** Services that run outside the project, and what it gets there. The others get their own instance. */
const HOSTED: Record<string, string> = {
  keycloak: "Le projet reçoit son propre realm sur le Keycloak de la plateforme.",
  s3: "Le projet utilise son propre bucket chez OVHcloud. Le bucket et ses clés d’accès doivent être créés séparément.",
};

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
  const [step, setStep] = useState<"select" | "configure" | "confirm">("select");
  const [selected, setSelected] = useState("");
  const [size, setSize] = useState("small");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [operation, setOperation] = useState<OperationSummaryInfo | null>(null);

  const available = Object.entries(SERVICES).filter(([name]) => !existingServices.includes(name));
  const service = SERVICES[selected];
  const mode = selected in HOSTED ? "shared" : "dedicated";

  if (!canPerformAction("service:add", session?.roles) || available.length === 0) return null;

  function close() {
    setOpen(false);
    setStep("select");
    setSelected("");
    setSize("small");
    setError(null);
    setOperation(null);
  }

  function done() {
    close();
    onAdded();
  }

  async function submit() {
    setSubmitting(true);
    setError(null);
    setOperation(null);
    try {
      const response = await fetch(`/api/projects/${projectName}/services`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serviceType: selected,
          mode,
          options: mode === "dedicated" ? [`--preset=${size}`] : [],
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
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          {step === "select" && "Choisissez le service à ajouter au projet."}
          {step === "configure" && `Réglages de ${service?.label}`}
          {step === "confirm" && "Vérifiez, puis confirmez."}
        </p>
        <div className="py-5">
          {/* Step 1: Select */}
          {step === "select" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {available.map(([type, svc]) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => {
                    setSelected(type);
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
                      <span className="text-[11px] text-[var(--color-text-faint)] uppercase">
                        {svc.category}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--color-text-muted)]">
                      {svc.description}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Step 2: Configure */}
          {step === "configure" && service && (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-lg bg-[var(--color-bg)] p-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--color-accent)]/10 text-xs font-bold text-[var(--color-accent)]">
                  {service.icon}
                </span>
                <div>
                  <span className="font-semibold">{service.label}</span>
                  <span className="ml-2 text-xs text-[var(--color-text-faint)]">{service.category}</span>
                </div>
              </div>

              <p className="text-sm text-[var(--color-text-muted)]">
                {HOSTED[selected] ??
                  "Le projet reçoit sa propre instance, avec son stockage. Les autres projets n’y ont pas accès."}
              </p>

              {/* Preset (dedicated only) */}
              {mode === "dedicated" && (
                <div>
                  <p className="mb-2 block text-xs font-medium text-[var(--color-text-muted)]">
                    Taille
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {SIZES.map((p) => (
                      <button
                        key={p.value}
                        type="button"
                        aria-pressed={size === p.value}
                        onClick={() => setSize(p.value)}
                        className={`rounded-lg border p-2.5 text-center text-sm transition-colors ${
                          size === p.value
                            ? "border-[var(--color-accent)] bg-[var(--color-accent)]/5"
                            : "border-[var(--color-border)] bg-[var(--color-bg)]"
                        }`}
                      >
                        <span className="font-medium">{p.label}</span>
                        <p className="mt-0.5 text-[11px] text-[var(--color-text-faint)]">
                          {p.cpu}
                        </p>
                        <p className="text-[11px] text-[var(--color-text-faint)]">
                          {p.memory}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 3: Confirm */}
          {step === "confirm" && service && (
            <div className="space-y-3">
              <div className="rounded-lg bg-[var(--color-bg)] p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-[var(--color-text-muted)]">Service</span>
                  <span className="font-medium">{service.label}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--color-text-muted)]">Mode</span>
                  <span className="font-medium">{SERVICE_MODES[mode]}</span>
                </div>
                {mode === "dedicated" && (
                  <div className="flex justify-between">
                    <span className="text-[var(--color-text-muted)]">Taille</span>
                    <span className="font-medium">{SIZES.find((item) => item.value === size)?.label}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[var(--color-text-muted)]">Projet</span>
                  <span className="font-medium">{projectName}</span>
                </div>
              </div>
              <OperationSummary
                operation={operation}
                action="add-service"
                target={service.label}
                requesting={submitting}
                error={error}
                onSucceeded={done}
                onFailed={setOperation}
              />
            </div>
          )}
        </div>
        <div className="flex justify-between gap-3 border-t border-[var(--color-border)] pt-4">
          <button
            type="button"
            onClick={() => (step === "select" ? close() : setStep(step === "confirm" ? "configure" : "select"))}
            className={secondaryButton}
          >
            {step === "select" ? "Annuler" : "Retour"}
          </button>
          {step === "configure" && (
            <button type="button" onClick={() => setStep("confirm")} className={primaryButton}>
              Vérifier
            </button>
          )}
          {step === "confirm" && (
            <button
              type="button"
              onClick={submit}
              disabled={submitting || isPendingOperation(operation)}
              className={primaryButton}
            >
              {submitting ? "Envoi…" : "Ajouter"}
            </button>
          )}
        </div>
      </Dialog>
    </>
  );
}
