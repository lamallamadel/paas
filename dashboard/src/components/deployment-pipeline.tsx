"use client";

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
      { label: "Source", status: fetchStatus },
      { label: "Construction", status: buildStepStatus },
      { label: "Publication", status: pushStatus },
      { label: "Déploiement", status: deployStepStatus },
      { label: "Santé", status: healthStatus },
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
    { label: "Santé", status: healthStatus },
  ];
}

export function DeploymentPipeline(props: PipelineProps) {
  const steps = deriveSteps(props);

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
      <div className="mb-4 text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
        Étapes du déploiement
      </div>
      <div className="flex items-center gap-0">
        {steps.map((step, i) => (
          <div key={step.label} className="flex flex-1 items-center last:flex-none">
            <div className="flex flex-col items-center gap-1.5">
              <StepIcon status={step.status} />
              <span
                className={`whitespace-nowrap text-xs font-medium ${
                  step.status === "completed"
                    ? "text-emerald-300"
                    : step.status === "in_progress"
                      ? "text-amber-300"
                      : step.status === "failed"
                        ? "text-red-300"
                        : "text-[var(--color-text-muted)]"
                }`}
              >
                {step.label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div
                className={`mx-2 mt-[-1.25rem] h-0.5 flex-1 ${
                  step.status === "completed"
                    ? "bg-emerald-500/50"
                    : step.status === "failed"
                      ? "bg-red-500/30"
                      : "bg-[var(--color-border)]"
                }`}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function StepIcon({ status }: { status: StepStatus }) {
  const base = "flex items-center justify-center w-8 h-8 rounded-full border-2";

  if (status === "completed") {
    return (
      <div className={`${base} border-emerald-500 bg-emerald-500/15`}>
        <svg className="h-4 w-4 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      </div>
    );
  }

  if (status === "in_progress") {
    return (
      <div className={`${base} border-amber-500 bg-amber-500/15`}>
        <div className="h-3.5 w-3.5 rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
      </div>
    );
  }

  if (status === "failed") {
    return (
      <div className={`${base} border-red-500 bg-red-500/15`}>
        <svg className="h-4 w-4 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </div>
    );
  }

  return (
    <div className={`${base} border-[var(--color-border)] bg-[var(--color-bg)]`}>
      <div className="h-2 w-2 rounded-full bg-[var(--color-text-muted)]/30" />
    </div>
  );
}
