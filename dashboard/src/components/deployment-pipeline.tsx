"use client";

import { Check, Circle, Loader, X } from "lucide-react";

type StepStatus = "completed" | "in_progress" | "failed" | "pending";

interface PipelineStep {
  label: string;
  status: StepStatus;
}

interface PipelineProps {
  sourceType?: "image" | "git" | "local" | "unknown";
  buildRequired: boolean;
  buildStatus: string;
  deployStatus: "running" | "pending" | "error" | "unknown";
  totalReplicas: number;
  readyReplicas: number;
  imageConfigured?: boolean;
  imagePlaceholder?: boolean;
  deployable?: boolean;
  activeAction?: "deploy" | "restart" | "refresh" | "rollback" | "operation" | null;
  operationStatus?: string;
}

function deriveSteps(props: PipelineProps): PipelineStep[] {
  const {
    sourceType = "unknown",
    buildRequired,
    buildStatus,
    deployStatus,
    totalReplicas,
    readyReplicas,
    imageConfigured = false,
    imagePlaceholder = false,
    deployable = false,
    activeAction = null,
    operationStatus = "",
  } = props;

  const hasDeployment = totalReplicas > 0;
  const allReady = readyReplicas === totalReplicas && totalReplicas > 0;
  const deployOperationActive =
    activeAction === "deploy" &&
    ["request_sent", "accepted", "running"].includes(operationStatus);
  const deployOperationSucceeded =
    activeAction === "deploy" && operationStatus === "succeeded";

  if (sourceType === "git" || buildRequired) {
    const fetchStatus: StepStatus =
      buildStatus === "not_started" && deployOperationActive
        ? "in_progress"
        : buildStatus === "not_started" && deployOperationSucceeded
          ? "completed"
          : buildStatus === "not_started"
            ? "pending"
            : buildStatus === "running" || buildStatus === "succeeded" || buildStatus === "failed" || buildStatus === "pending"
              ? "completed"
              : "pending";

    const buildStepStatus: StepStatus =
      buildStatus === "succeeded" || (buildStatus === "not_started" && deployOperationSucceeded)
        ? "completed"
        : buildStatus === "running" || (buildStatus === "not_started" && deployOperationActive)
          ? "in_progress"
          : buildStatus === "failed"
            ? "failed"
            : "pending";

    const pushStatus: StepStatus =
      buildStatus === "succeeded" || (buildStatus === "not_started" && deployOperationSucceeded)
        ? "completed"
        : buildStatus === "failed"
          ? "failed"
          : buildStatus === "not_started" && deployOperationActive
            ? "in_progress"
            : "pending";

    const deployStepStatus: StepStatus =
      buildStatus === "failed"
        ? "pending"
        : hasDeployment
          ? deployStatus === "error"
            ? "failed"
            : "completed"
          : buildStatus === "succeeded"
            ? "in_progress"
            : "pending";

    const healthStatus: StepStatus =
      buildStatus === "failed"
        ? "pending"
        : allReady
          ? "completed"
          : deployStatus === "error"
            ? "failed"
            : hasDeployment
              ? "in_progress"
              : "pending";

    return [
      { label: "Récupération du code", status: fetchStatus },
      { label: "Construction", status: buildStepStatus },
      { label: "Publication de l’image", status: pushStatus },
      { label: "Déploiement", status: deployStepStatus },
      { label: "Contrôle de santé", status: healthStatus },
    ];
  }

  const imageStepStatus: StepStatus =
    imageConfigured
      ? "completed"
      : imagePlaceholder
        ? "failed"
        : "pending";

  const deployStepStatus: StepStatus =
    !deployable
      ? "pending"
      : hasDeployment
        ? deployStatus === "error"
          ? "failed"
          : "completed"
        : "pending";

  const healthStatus: StepStatus =
    !deployable
      ? "pending"
      : allReady
        ? "completed"
        : deployStatus === "error"
          ? "failed"
          : hasDeployment
            ? "in_progress"
            : "pending";

  return [
    { label: "Image", status: imageStepStatus },
    { label: "Déploiement", status: deployStepStatus },
    { label: "Contrôle de santé", status: healthStatus },
  ];
}

const LOOKS: Record<StepStatus, { icon: typeof Check; color: string; label: string }> = {
  completed: { icon: Check, color: "text-[var(--color-success)]", label: "terminé" },
  in_progress: { icon: Loader, color: "text-[var(--color-primary)]", label: "en cours" },
  failed: { icon: X, color: "text-[var(--color-error)]", label: "échec" },
  pending: { icon: Circle, color: "text-[var(--color-text-muted)]", label: "à venir" },
};

export function DeploymentPipeline(props: PipelineProps) {
  return (
    <ol
      aria-label="Étapes du déploiement"
      className="flex flex-col gap-x-8 gap-y-3 rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-4 text-sm sm:flex-row sm:flex-wrap"
    >
      {deriveSteps(props).map((step) => {
        const { icon: Icon, color, label } = LOOKS[step.status];
        return (
          <li key={step.label} className="flex items-center gap-2">
            <Icon
              aria-hidden="true"
              size={16}
              className={`${color} ${step.status === "in_progress" ? "motion-safe:animate-spin" : ""}`}
            />
            <span className={step.status === "pending" ? "text-[var(--color-text-muted)]" : ""}>{step.label}</span>
            <span className="sr-only">: {label}</span>
          </li>
        );
      })}
    </ol>
  );
}
