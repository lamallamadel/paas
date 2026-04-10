"use client";

type StepStatus = "completed" | "in_progress" | "failed" | "pending";

interface PipelineStep {
  label: string;
  status: StepStatus;
}

interface PipelineProps {
  buildRequired: boolean;
  buildStatus: string;
  deployStatus: "running" | "pending" | "error" | "unknown";
  totalReplicas: number;
  readyReplicas: number;
}

function deriveSteps(props: PipelineProps): PipelineStep[] {
  const { buildRequired, buildStatus, deployStatus, totalReplicas, readyReplicas } = props;

  const hasDeployment = totalReplicas > 0;
  const allReady = readyReplicas === totalReplicas && totalReplicas > 0;

  if (buildRequired) {
    const buildDone = buildStatus === "succeeded";
    const buildRunning = buildStatus === "running";
    const buildFailed = buildStatus === "failed";

    const fetchStatus: StepStatus = buildDone || buildRunning
      ? "completed"
      : buildFailed ? "failed" : "pending";

    const buildStepStatus: StepStatus = buildDone
      ? "completed"
      : buildRunning ? "in_progress" : buildFailed ? "failed" : "pending";

    const pushStatus: StepStatus = buildDone
      ? "completed"
      : buildRunning ? "pending" : buildFailed ? "failed" : "pending";

    const deployStepStatus: StepStatus = buildFailed
      ? "pending"
      : hasDeployment
        ? "completed"
        : buildDone ? "in_progress" : "pending";

    const healthStatus: StepStatus = buildFailed
      ? "pending"
      : allReady
        ? "completed"
        : deployStatus === "error"
          ? "failed"
          : hasDeployment ? "in_progress" : "pending";

    return [
      { label: "Fetch Source", status: fetchStatus },
      { label: "Build", status: buildStepStatus },
      { label: "Push Image", status: pushStatus },
      { label: "Deploy", status: deployStepStatus },
      { label: "Health Check", status: healthStatus },
    ];
  }

  // Image-source apps
  const validateStatus: StepStatus = "completed";
  const renderStatus: StepStatus = "completed";

  const deployStepStatus: StepStatus = hasDeployment
    ? "completed"
    : deployStatus === "error" ? "failed" : "in_progress";

  const healthStatus: StepStatus = allReady
    ? "completed"
    : deployStatus === "error"
      ? "failed"
      : hasDeployment ? "in_progress" : "pending";

  return [
    { label: "Validate", status: validateStatus },
    { label: "Render", status: renderStatus },
    { label: "Deploy", status: deployStepStatus },
    { label: "Health Check", status: healthStatus },
  ];
}

export function DeploymentPipeline(props: PipelineProps) {
  const steps = deriveSteps(props);

  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
      <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)] mb-4">
        Deployment Pipeline
      </div>
      <div className="flex items-center gap-0">
        {steps.map((step, i) => (
          <div key={step.label} className="flex items-center flex-1 last:flex-none">
            <div className="flex flex-col items-center gap-1.5">
              <StepIcon status={step.status} />
              <span className={`text-xs font-medium whitespace-nowrap ${
                step.status === "completed"
                  ? "text-emerald-300"
                  : step.status === "in_progress"
                    ? "text-amber-300"
                    : step.status === "failed"
                      ? "text-red-300"
                      : "text-[var(--color-text-muted)]"
              }`}>
                {step.label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div className={`flex-1 h-0.5 mx-2 mt-[-1.25rem] ${
                step.status === "completed"
                  ? "bg-emerald-500/50"
                  : step.status === "failed"
                    ? "bg-red-500/30"
                    : "bg-[var(--color-border)]"
              }`} />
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
        <svg className="w-4 h-4 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      </div>
    );
  }

  if (status === "in_progress") {
    return (
      <div className={`${base} border-amber-500 bg-amber-500/15`}>
        <div className="w-3.5 h-3.5 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (status === "failed") {
    return (
      <div className={`${base} border-red-500 bg-red-500/15`}>
        <svg className="w-4 h-4 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
        </svg>
      </div>
    );
  }

  return (
    <div className={`${base} border-[var(--color-border)] bg-[var(--color-bg)]`}>
      <div className="w-2 h-2 rounded-full bg-[var(--color-text-muted)]/30" />
    </div>
  );
}
