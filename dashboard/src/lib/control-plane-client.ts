import { controlPlaneAuthHeaders } from "./control-plane-auth";
import type { AppCharts } from "./app-charts";
import type { AppConnections, AppHook, AppRevisionsPayload, ActionResult, BuildResult, CreateResult, AppDiffPayload, AppDoctorPayload, AppEventsPayload, AppHealthPayload, AppInfo, AppMetricsPayload, AppStatusPayload, ProjectInfo, ProjectListPayload, ProjectStatusPayload, RmResult, ServiceActionResult, ServiceInfoPayload, TopologyData } from "./types";

export type ControlPlaneContractKind = "app" | "project";

export type PlatformModulePayload = Record<string, unknown>;

export type PlatformRestartPayload = {
  status?: string;
  message?: string;
  error?: string;
  detail?: string;
};

export type ProjectThemePreviewPayload = Record<string, unknown>;

export type AppLogsPayload = {
  name?: string;
  namespace?: string;
  pod?: string | null;
  container?: string | null;
  lines?: string[];
  output?: string;
  previous?: boolean;
};

export type AppManifestsPayload = {
  outputDir: string;
  manifests: Array<{ name: string; content: string }>;
};

export type AppBuildStatusPayload = Record<string, unknown>;

export type AuditEntry = {
  at: string;
  actorId: string;
  actorName?: string | null;
  roles: string[];
  action: string;
  target?: string | null;
  status: number;
  outcome: "accepted" | "refused" | "failed";
};

export type OperationsListPayload = {
  operations: Array<OperationEnvelope<Record<string, unknown>>>;
  count: number;
  total: number;
  limit: number;
  status?: string | null;
};

export type OperationEnvelope<T> = {
  operationId: string;
  type: string;
  status: string;
  target?: Record<string, unknown>;
  params?: Record<string, unknown>;
  result?: T | null;
  error?: string | null;
  createdAt?: string;
  updatedAt?: string;
  startedAt?: string;
  finishedAt?: string;
};

type OperationDecorated<T> = T & {
  operationId: string;
  operationType: string;
  operationStatus: string;
  operationSummary: string;
  operation: OperationEnvelope<T>;
};

function dashboardOperationExecution(): "sync" | "async" {
  return process.env.PAAS_DASHBOARD_OPERATION_EXECUTION === "async" ? "async" : "sync";
}

function operationRequest<T extends Record<string, unknown>>(
  payload: T
): T & { asOperation: true; execution: "sync" | "async" } {
  return {
    ...payload,
    asOperation: true,
    execution: dashboardOperationExecution(),
  };
}

function materializeOperation<T>(operation: OperationEnvelope<T>): OperationDecorated<T> {
  const result =
    operation.result && typeof operation.result === "object"
      ? ({ ...(operation.result as object) } as Record<string, unknown>)
      : ({ ...(operation as object) } as Record<string, unknown>);

  const operationSummary = operation.operationId
    ? `Operation ${operation.operationId} · ${operation.type} · ${operation.status}`
    : "Operation completed";

  if (!("success" in result)) {
    result.success =
      operation.status === "succeeded" ||
      operation.status === "accepted" ||
      operation.status === "running";
  }

  const existingOutput = typeof result.output === "string" ? result.output.trim() : "";
  result.output = existingOutput ? `${existingOutput}\n${operationSummary}` : operationSummary;

  if (operation.error && !("error" in result)) {
    result.error = operation.error;
  }

  return {
    ...(result as T),
    operationId: operation.operationId,
    operationType: operation.type,
    operationStatus: operation.status,
    operationSummary,
    operation,
  };
}


export function operationHttpStatus(
  result: unknown,
  completedStatus: 200 | 201 = 200
): 200 | 201 | 202 {
  if (
    result &&
    typeof result === "object" &&
    "operationStatus" in result
  ) {
    const operationStatus = String(
      (result as { operationStatus?: unknown }).operationStatus ?? ""
    );

    if (operationStatus === "accepted" || operationStatus === "running") {
      return 202;
    }
  }

  return completedStatus;
}


export type AppMetricsSeriesPayload = {
  name: string;
  namespace: string;
  range: string;
  series: Array<{ metric: string; values: [number, string][] }>;
  warnings?: string[];
};

export type ControlPlaneValidationResult = {
  valid: boolean;
  kind?: string;
  path?: string;
  errors: string[];
  warnings: string[];
  output?: string;
  normalizedYaml?: string | null;
};

export type ControlPlaneAppContractResult = {
  success: boolean;
  name?: string;
  namespace?: string;
  contractPath?: string | null;
  yaml?: string;
  validation?: ControlPlaneValidationResult;
  warnings?: string[];
  error?: string;
};

export type ControlPlaneProjectAppRefResult = {
  success: boolean;
  projectName?: string;
  projectPath?: string;
  appRef?: string;
  yaml?: string;
  validation?: ControlPlaneValidationResult;
  warnings?: string[];
  error?: string;
};

type ValidateContractInput = {
  kind: ControlPlaneContractKind;
  yaml?: string;
  path?: string;
};

type CreateAppContractInput = Record<string, unknown>;

function controlPlaneBaseUrl(): string | null {
  const raw = process.env.CONTROL_PLANE_URL || process.env.PAAS_CONTROL_PLANE_URL || "";
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed.replace(/\/+$/, "") : null;
}

function timeoutMs(): number {
  const raw = Number(process.env.CONTROL_PLANE_TIMEOUT_MS || "3000");
  return Number.isFinite(raw) && raw > 0 ? raw : 3000;
}

async function postControlPlane<T>(path: string, input: unknown): Promise<T | null> {
  const baseUrl = controlPlaneBaseUrl();
  if (!baseUrl) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs());

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(await controlPlaneAuthHeaders()),
      },
      body: JSON.stringify(input),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(
        `control-plane request failed with HTTP ${response.status}${body ? `: ${body}` : ""}`
      );
    }

    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

async function getControlPlane<T>(path: string): Promise<T | null> {
  const baseUrl = controlPlaneBaseUrl();
  if (!baseUrl) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs());

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "GET",
      headers: await controlPlaneAuthHeaders(),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(
        `control-plane request failed with HTTP ${response.status}${body ? `: ${body}` : ""}`
      );
    }

    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

export async function validateContractViaControlPlane(
  input: ValidateContractInput
): Promise<ControlPlaneValidationResult | null> {
  const payload = await postControlPlane<ControlPlaneValidationResult>(
    "/v1/contracts/validate",
    input
  );

  if (!payload) {
    return null;
  }

  return {
    valid: Boolean(payload.valid),
    kind: payload.kind,
    path: payload.path,
    errors: Array.isArray(payload.errors) ? payload.errors : [],
    warnings: Array.isArray(payload.warnings) ? payload.warnings : [],
    output: typeof payload.output === "string" ? payload.output : "",
    normalizedYaml:
      typeof payload.normalizedYaml === "string" ? payload.normalizedYaml : null,
  };
}

export async function createAppContractViaControlPlane(
  input: CreateAppContractInput
): Promise<ControlPlaneAppContractResult | null> {
  const payload = await postControlPlane<ControlPlaneAppContractResult>(
    "/v1/apps/contract",
    input
  );

  if (!payload) {
    return null;
  }

  return {
    success: Boolean(payload.success),
    name: payload.name,
    namespace: payload.namespace,
    contractPath: payload.contractPath ?? null,
    yaml: typeof payload.yaml === "string" ? payload.yaml : "",
    validation: payload.validation
      ? {
          valid: Boolean(payload.validation.valid),
          kind: payload.validation.kind,
          path: payload.validation.path,
          errors: Array.isArray(payload.validation.errors) ? payload.validation.errors : [],
          warnings: Array.isArray(payload.validation.warnings)
            ? payload.validation.warnings
            : [],
          output:
            typeof payload.validation.output === "string"
              ? payload.validation.output
              : "",
          normalizedYaml:
            typeof payload.validation.normalizedYaml === "string"
              ? payload.validation.normalizedYaml
              : null,
        }
      : undefined,
    warnings: Array.isArray(payload.warnings) ? payload.warnings : [],
    error: typeof payload.error === "string" ? payload.error : undefined,
  };
}


export async function addProjectAppRefViaControlPlane(
  projectNameOrInput:
    | string
    | {
        projectName: string;
        appRef?: string;
        appName?: string;
        projectPath?: string;
        write?: boolean;
      },
  maybeInput: {
    appRef?: string;
    appName?: string;
    projectPath?: string;
    write?: boolean;
  } = {}
): Promise<ControlPlaneProjectAppRefResult | null> {
  const input =
    typeof projectNameOrInput === "string"
      ? { ...maybeInput, projectName: projectNameOrInput }
      : projectNameOrInput;

  const projectName = input.projectName;
  if (!projectName) return null;

  const payload = await postControlPlane<OperationEnvelope<ControlPlaneProjectAppRefResult>>(
    `/v1/projects/${encodeURIComponent(projectName)}/apps`,
    operationRequest({ ...input })
  );

  return payload ? materializeOperation<ControlPlaneProjectAppRefResult>(payload) : null;
}


export async function listAppsViaControlPlane(): Promise<AppInfo[] | null> {
  const payload = await getControlPlane<{ items?: AppInfo[] } | AppInfo[]>("/v1/apps");
  if (!payload) {
    return null;
  }
  if (Array.isArray(payload)) {
    return payload;
  }
  return Array.isArray(payload.items) ? payload.items : null;
}

export async function getAppInfoViaControlPlane(
  appName: string
): Promise<AppInfo | null> {
  return getControlPlane<AppInfo>(`/v1/apps/${encodeURIComponent(appName)}`);
}

export async function getAppStatusViaControlPlane(
  appName: string
): Promise<AppStatusPayload | null> {
  return getControlPlane<AppStatusPayload>(
    `/v1/apps/${encodeURIComponent(appName)}/status`
  );
}


export async function getAppHealthViaControlPlane(
  appName: string
): Promise<AppHealthPayload | null> {
  return getControlPlane<AppHealthPayload>(
    `/v1/apps/${encodeURIComponent(appName)}/health`
  );
}

export async function getAppEventsViaControlPlane(
  appName: string
): Promise<AppEventsPayload | null> {
  return getControlPlane<AppEventsPayload>(
    `/v1/apps/${encodeURIComponent(appName)}/events`
  );
}

export async function getAppConnectionsViaControlPlane(appName: string): Promise<AppConnections | null> {
  return getControlPlane<AppConnections>(`/v1/apps/${encodeURIComponent(appName)}/connections`);
}

export async function getAppDoctorViaControlPlane(
  appName: string
): Promise<AppDoctorPayload | null> {
  return getControlPlane<AppDoctorPayload>(
    `/v1/apps/${encodeURIComponent(appName)}/doctor`
  );
}

export async function getAppDiffViaControlPlane(
  appName: string
): Promise<AppDiffPayload | null> {
  return getControlPlane<AppDiffPayload>(
    `/v1/apps/${encodeURIComponent(appName)}/diff`
  );
}

export async function getAppMetricsViaControlPlane(
  appName: string
): Promise<AppMetricsPayload | null> {
  return getControlPlane<AppMetricsPayload>(
    `/v1/apps/${encodeURIComponent(appName)}/metrics`
  );
}


export async function listProjectsViaControlPlane(): Promise<ProjectListPayload | null> {
  return getControlPlane<ProjectListPayload>("/v1/projects");
}

export async function getProjectInfoViaControlPlane(
  projectName: string
): Promise<ProjectInfo | null> {
  return getControlPlane<ProjectInfo>(`/v1/projects/${encodeURIComponent(projectName)}`);
}

export async function getProjectStatusViaControlPlane(
  projectName: string
): Promise<ProjectStatusPayload | null> {
  return getControlPlane<ProjectStatusPayload>(
    `/v1/projects/${encodeURIComponent(projectName)}/status`
  );
}

export async function getProjectEventsViaControlPlane(
  projectName: string
): Promise<AppEventsPayload | null> {
  return getControlPlane<AppEventsPayload>(
    `/v1/projects/${encodeURIComponent(projectName)}/events`
  );
}

export async function getProjectDoctorViaControlPlane(
  projectName: string
): Promise<AppDoctorPayload | null> {
  return getControlPlane<AppDoctorPayload>(
    `/v1/projects/${encodeURIComponent(projectName)}/doctor`
  );
}

export async function getProjectDiffViaControlPlane(
  projectName: string
): Promise<AppDiffPayload | null> {
  return getControlPlane<AppDiffPayload>(
    `/v1/projects/${encodeURIComponent(projectName)}/diff`
  );
}


export async function deployAppViaControlPlane(
  appName: string
): Promise<ActionResult | null> {
  const payload = await postControlPlane<OperationEnvelope<ActionResult>>(
    `/v1/apps/${encodeURIComponent(appName)}/deploy`,
    operationRequest({})
  );

  return payload ? materializeOperation<ActionResult>(payload) : null;
}

export async function restartAppViaControlPlane(
  appName: string
): Promise<ActionResult | null> {
  const payload = await postControlPlane<OperationEnvelope<ActionResult>>(
    `/v1/apps/${encodeURIComponent(appName)}/restart`,
    operationRequest({})
  );

  return payload ? materializeOperation<ActionResult>(payload) : null;
}

export async function refreshAppViaControlPlane(
  appName: string
): Promise<ActionResult | null> {
  const payload = await postControlPlane<OperationEnvelope<ActionResult>>(
    `/v1/apps/${encodeURIComponent(appName)}/refresh`,
    operationRequest({})
  );

  return payload ? materializeOperation<ActionResult>(payload) : null;
}

export async function rollbackAppViaControlPlane(appName: string, revision: number): Promise<ActionResult | null> {
  const payload = await postControlPlane<OperationEnvelope<ActionResult>>(
    `/v1/apps/${encodeURIComponent(appName)}/rollback`,
    operationRequest({ revision })
  );

  return payload ? materializeOperation<ActionResult>(payload) : null;
}

export async function listRevisionsViaControlPlane(appName: string): Promise<AppRevisionsPayload | null> {
  return getControlPlane<AppRevisionsPayload>(`/v1/apps/${encodeURIComponent(appName)}/revisions`);
}

const hookPath = (appName: string) => `/v1/apps/${encodeURIComponent(appName)}/hook`;

export async function getHookViaControlPlane(appName: string): Promise<AppHook | null> {
  return getControlPlane<AppHook>(hookPath(appName));
}

/** Also replaces the secret of an address that exists. */
export async function createHookViaControlPlane(appName: string): Promise<(AppHook & { secret: string }) | null> {
  return postControlPlane<AppHook & { secret: string }>(hookPath(appName), {});
}

export async function deleteHookViaControlPlane(appName: string): Promise<AppHook | null> {
  return postControlPlane<AppHook>(`${hookPath(appName)}/delete`, {});
}

export async function changeSettingsViaControlPlane(
  appName: string,
  changes: object
): Promise<{ name: string; changed: string[] } | null> {
  return postControlPlane(`/v1/apps/${encodeURIComponent(appName)}/settings`, changes);
}

type AppSecrets = { name: string; secrets: string[] };

export async function setSecretViaControlPlane(appName: string, variable: unknown, value: unknown): Promise<AppSecrets | null> {
  return postControlPlane<AppSecrets>(`/v1/apps/${encodeURIComponent(appName)}/secrets`, { variable, value });
}

export async function removeSecretViaControlPlane(appName: string, variable: unknown): Promise<AppSecrets | null> {
  return postControlPlane<AppSecrets>(`/v1/apps/${encodeURIComponent(appName)}/secrets/delete`, { variable });
}

/** Passes on a call from outside. Its signature covers the exact bytes, and no person is involved. */
export async function forwardHookCall(
  appName: string,
  body: Buffer,
  headers: Record<string, string>
): Promise<{ status: number; payload: unknown }> {
  const baseUrl = controlPlaneBaseUrl();
  if (!baseUrl) throw new Error("the control plane is not configured");
  const response = await fetch(`${baseUrl}/v1/hooks/apps/${encodeURIComponent(appName)}`, {
    method: "POST",
    headers,
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(timeoutMs()),
  });
  return { status: response.status, payload: await response.json() };
}

export async function deleteAppViaControlPlane(
  appName: string,
  options: { purge?: boolean } = {}
): Promise<RmResult | null> {
  const payload = await postControlPlane<OperationEnvelope<RmResult>>(
    `/v1/apps/${encodeURIComponent(appName)}/delete`,
    operationRequest({ ...options })
  );

  return payload ? materializeOperation<RmResult>(payload) : null;
}

export async function deployProjectViaControlPlane(
  projectName: string
): Promise<ActionResult | null> {
  const payload = await postControlPlane<OperationEnvelope<ActionResult>>(
    `/v1/projects/${encodeURIComponent(projectName)}/deploy`,
    operationRequest({})
  );

  return payload ? materializeOperation<ActionResult>(payload) : null;
}

export async function deleteProjectViaControlPlane(
  projectName: string,
  options: { purge?: boolean } = {}
): Promise<RmResult | null> {
  const payload = await postControlPlane<OperationEnvelope<RmResult>>(
    `/v1/projects/${encodeURIComponent(projectName)}/delete`,
    operationRequest({ ...options })
  );

  return payload ? materializeOperation<RmResult>(payload) : null;
}

export async function getAppLogsViaControlPlane(
  appName: string,
  input: { previous?: boolean } = {}
): Promise<AppLogsPayload | null> {
  const params = new URLSearchParams();
  if (input.previous) {
    params.set("previous", "true");
  }
  const query = params.toString();
  return getControlPlane<AppLogsPayload>(
    `/v1/apps/${encodeURIComponent(appName)}/logs${query ? `?${query}` : ""}`
  );
}


export async function getAppChartsViaControlPlane(appName: string, range: string): Promise<AppCharts | null> {
  return getControlPlane<AppCharts>(`/v1/apps/${encodeURIComponent(appName)}/charts?range=${encodeURIComponent(range)}`);
}

export async function getAppMetricsSeriesViaControlPlane(
  appName: string,
  input: { range?: string; metrics?: string[] } = {}
): Promise<AppMetricsSeriesPayload | null> {
  const params = new URLSearchParams();
  if (input.range) {
    params.set("range", input.range);
  }
  if (input.metrics?.length) {
    params.set("metrics", input.metrics.join(","));
  }
  const query = params.toString();
  return getControlPlane<AppMetricsSeriesPayload>(
    `/v1/apps/${encodeURIComponent(appName)}/metrics-series${query ? `?${query}` : ""}`
  );
}


export async function getServiceInfoViaControlPlane(
  projectName: string,
  serviceType: string
): Promise<ServiceInfoPayload | null> {
  return getControlPlane<ServiceInfoPayload>(
    `/v1/projects/${encodeURIComponent(projectName)}/services/${encodeURIComponent(serviceType)}`
  );
}

export async function addServiceViaControlPlane(
  projectName: string,
  input: { serviceType: string; mode: string; options?: string[] }
): Promise<ServiceActionResult | null> {
  const payload = await postControlPlane<OperationEnvelope<ServiceActionResult>>(
    `/v1/projects/${encodeURIComponent(projectName)}/services`,
    operationRequest({ ...input })
  );

  return payload ? materializeOperation<ServiceActionResult>(payload) : null;
}

export async function removeServiceViaControlPlane(
  projectName: string,
  serviceType: string
): Promise<ServiceActionResult | null> {
  const payload = await postControlPlane<OperationEnvelope<ServiceActionResult>>(
    `/v1/projects/${encodeURIComponent(projectName)}/services/${encodeURIComponent(serviceType)}`,
    operationRequest({})
  );

  return payload ? materializeOperation<ServiceActionResult>(payload) : null;
}

export async function attachServiceViaControlPlane(
  projectName: string,
  serviceType: string,
  input: {
    appName: string;
    variables?: Record<string, string>;
    values?: Record<string, string>;
    theme?: { login?: string };
  }
): Promise<ServiceActionResult | null> {
  const payload = await postControlPlane<OperationEnvelope<ServiceActionResult>>(
    `/v1/projects/${encodeURIComponent(projectName)}/services/${encodeURIComponent(serviceType)}/attach`,
    operationRequest({ ...input })
  );

  return payload ? materializeOperation<ServiceActionResult>(payload) : null;
}

export async function detachServiceViaControlPlane(
  projectName: string,
  serviceType: string,
  input: { appName: string }
): Promise<ServiceActionResult | null> {
  const payload = await postControlPlane<OperationEnvelope<ServiceActionResult>>(
    `/v1/projects/${encodeURIComponent(projectName)}/services/${encodeURIComponent(serviceType)}/detach`,
    operationRequest({ ...input })
  );

  return payload ? materializeOperation<ServiceActionResult>(payload) : null;
}

export async function getProjectTopologyViaControlPlane(
  projectName: string
): Promise<TopologyData | null> {
  return getControlPlane<TopologyData>(
    `/v1/projects/${encodeURIComponent(projectName)}/topology`
  );
}


export async function getPlatformModuleViaControlPlane(
  module: "database" | "cache" | "auth" | "messaging" | "edge" | "observability" | "backups"
): Promise<PlatformModulePayload | null> {
  return getControlPlane<PlatformModulePayload>(
    `/v1/platform/${encodeURIComponent(module)}`
  );
}


export async function restartPlatformDeploymentViaControlPlane(
  input: { name: string; namespace: string; dryRun?: boolean }
): Promise<PlatformRestartPayload | null> {
  const payload = await postControlPlane<OperationEnvelope<PlatformRestartPayload>>(
    "/v1/platform/actions/restart",
    operationRequest({ ...input })
  );

  return payload ? materializeOperation<PlatformRestartPayload>(payload) : null;
}

export async function getAppManifestsViaControlPlane(
  appName: string
): Promise<AppManifestsPayload | null> {
  return getControlPlane<AppManifestsPayload>(
    `/v1/apps/${encodeURIComponent(appName)}/manifests`
  );
}


export async function getProjectThemePreviewViaControlPlane(
  projectName: string,
  input: { appName?: string | null } = {}
): Promise<ProjectThemePreviewPayload | null> {
  return postControlPlane<ProjectThemePreviewPayload>(
    `/v1/projects/${encodeURIComponent(projectName)}/themes/preview`,
    input
  );
}


export async function createProjectViaControlPlane(
  input: { name: string; profile?: string }
): Promise<CreateResult | null> {
  const payload = await postControlPlane<OperationEnvelope<CreateResult>>(
    "/v1/projects",
    operationRequest({ ...input })
  );

  return payload ? materializeOperation<CreateResult>(payload) : null;
}

export async function getAppBuildStatusViaControlPlane(
  appName: string
): Promise<AppBuildStatusPayload | null> {
  return getControlPlane<AppBuildStatusPayload>(
    `/v1/apps/${encodeURIComponent(appName)}/build`
  );
}


export async function buildAppViaControlPlane(
  appName: string
): Promise<BuildResult | null> {
  const payload = await postControlPlane<OperationEnvelope<BuildResult>>(
    `/v1/apps/${encodeURIComponent(appName)}/build`,
    operationRequest({})
  );

  return payload ? materializeOperation<BuildResult>(payload) : null;
}

export async function getAppLogsStreamViaControlPlane(
  appName: string,
  options: { previous?: boolean } = {}
): Promise<ReadableStream<Uint8Array> | null> {
  const baseUrl =
    process.env.PAAS_CONTROL_PLANE_URL ||
    process.env.CONTROL_PLANE_URL ||
    "http://127.0.0.1:8787";

  const params = new URLSearchParams();
  params.set("follow", "true");
  if (options.previous) params.set("previous", "true");

  const response = await fetch(
    `${baseUrl.replace(/\/$/, "")}/v1/apps/${encodeURIComponent(appName)}/logs?${params.toString()}`,
    { cache: "no-store", headers: await controlPlaneAuthHeaders() }
  );

  if (!response.ok) {
    throw new Error(`control-plane request failed with HTTP ${response.status}: ${await response.text()}`);
  }

  return response.body;
}


export async function getOperationViaControlPlane(
  operationId: string
): Promise<OperationEnvelope<Record<string, unknown>> | null> {
  return getControlPlane<OperationEnvelope<Record<string, unknown>>>(
    `/v1/operations/${encodeURIComponent(operationId)}`
  );
}


export type ProjectMember = { id: string; login: string | null; name: string | null; role: string };

export async function getAccessViaControlPlane(input: {
  app?: string;
  project?: string;
}): Promise<{ project: string | null; role: string | null; permissions: string[] } | null> {
  const query = new URLSearchParams();
  if (input.app) query.set("app", input.app);
  if (input.project) query.set("project", input.project);
  return getControlPlane(`/v1/access?${query}`);
}

export async function listMembersViaControlPlane(project: string): Promise<{ members: ProjectMember[] } | null> {
  return getControlPlane(`/v1/projects/${encodeURIComponent(project)}/members`);
}

export async function setMemberViaControlPlane(
  project: string,
  login: unknown,
  role: unknown
): Promise<{ members: ProjectMember[] } | null> {
  return postControlPlane(`/v1/projects/${encodeURIComponent(project)}/members`, { login, role });
}

export async function removeMemberViaControlPlane(
  project: string,
  id: unknown
): Promise<{ members: ProjectMember[] } | null> {
  return postControlPlane(`/v1/projects/${encodeURIComponent(project)}/members/delete`, { id });
}

export async function listAuditViaControlPlane(limit: number): Promise<{ entries: AuditEntry[] } | null> {
  return getControlPlane<{ entries: AuditEntry[] }>(`/v1/audit?limit=${limit}`);
}

export async function listOperationsViaControlPlane(input: {
  limit?: number;
  status?: string;
} = {}): Promise<OperationsListPayload | null> {
  const params = new URLSearchParams();
  if (input.limit) params.set("limit", String(input.limit));
  if (input.status) params.set("status", input.status);

  const query = params.toString();
  return getControlPlane<OperationsListPayload>(
    `/v1/operations${query ? `?${query}` : ""}`
  );
}
