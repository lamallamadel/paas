export interface AppContract {
  name: string;
  namespace: string;
  image: string;
  port?: number;
  healthPath?: string;
  replicas?: number;
  scope?: "project" | "shared";
  containerName?: string;
  command?: string[];
  args?: string[];
  configMapName?: string;
  configMapData?: Record<string, string>;
  secretName?: string;
  serviceAccountName?: string;
  imagePullSecretName?: string;
  pvcMounts?: PvcMount[];
  ingress?: IngressConfig;
  service?: ServiceConfig;
  resources?: ResourceConfig;
  readinessProbe?: ProbeConfig;
  livenessProbe?: ProbeConfig;
  env?: EnvVar[];
  deploymentStrategy?: { type: string };
}

export interface EnvVar {
  name: string;
  value?: string;
  valueFrom?: {
    secretKeyRef: { name: string; key: string };
  };
}

export interface PvcMount {
  name: string;
  claimName: string;
  mountPath: string;
  size?: string;
  accessModes?: string[];
}

export interface IngressConfig {
  host: string;
  className?: string;
  middleware?: string;
}

export interface ServiceConfig {
  port?: number;
  ports?: { name: string; port: number; targetPort: number | string }[];
}

export interface ResourceConfig {
  requests?: { cpu?: string; memory?: string };
  limits?: { cpu?: string; memory?: string };
}

export interface ProbeConfig {
  httpGet?: { path: string; port: number | string };
  tcpSocket?: { port: number | string };
  initialDelaySeconds?: number;
  periodSeconds?: number;
  timeoutSeconds?: number;
  failureThreshold?: number;
}

export interface AppInfo extends AppContract {
  status: AppStatus;
  warnings: string[];
  url: string | null;
  /** The image comes from the repository of the app. */
  built?: boolean;
  profile: "default" | "nginx";
  contract: string;
  live: LiveResources;
}

export type AppStatus = "running" | "pending" | "error" | "unknown";

export interface LiveResources {
  deployments: LiveDeployment[];
  pods: LivePod[];
  services: LiveService[];
  ingresses: LiveIngress[];
  pvcs: LivePvc[];
}

export interface AppStatusPayload {
  name: string;
  namespace: string;
  host?: string | null;
  contract: string;
  warnings: string[];
  deployments: LiveDeployment[];
  pods: LivePod[];
  services: LiveService[];
  ingresses: LiveIngress[];
  pvcs: LivePvc[];
  status: AppStatus;
}

export interface AppEventsPayload {
  name: string;
  namespace: string;
  warnings: string[];
  events: AppEvent[];
}

export interface AppDiffPayload {
  name: string;
  namespace: string;
  contract: string;
  rendered: string;
  warnings: string[];
  hasChanges: boolean;
  diff: string;
}

export interface AppDoctorPayload {
  name: string;
  namespace: string;
  contract: string;
  rendered: string;
  overallStatus: "ok" | "warn" | "error";
  steps: Array<{
    name: string;
    status: "ok" | "warn" | "error";
    message: string;
  }>;
}

export interface AppEvent {
  type?: string | null;
  reason?: string | null;
  message?: string | null;
  count?: number | null;
  lastTimestamp?: string | null;
  involvedObject?: {
    kind?: string | null;
    name?: string | null;
  };
}

export interface LiveDeployment {
  name: string;
  namespace: string;
  replicas: number;
  readyReplicas: number;
  availableReplicas: number;
  updatedReplicas: number;
  image?: string | null;
  observedGeneration?: number | null;
}

export interface LivePod {
  name: string;
  phase: string;
  readyContainers: number;
  totalContainers: number;
  restartCount: number;
  nodeName?: string | null;
  waitingReason?: string | null;
}

export interface LiveService {
  name: string;
  type?: string | null;
  clusterIP?: string | null;
  ports: Array<{
    name?: string | null;
    port?: number | null;
    targetPort?: number | string | null;
    protocol?: string | null;
  }>;
}

export interface LiveIngress {
  name: string;
  className?: string | null;
  hosts: string[];
}

export interface LivePvc {
  name: string;
  status?: string | null;
  storageClassName?: string | null;
  accessModes: string[];
  capacity?: string | null;
}

export interface ContractReference {
  name: string;
  contractPath: string;
}

export interface ActionResult {
  name: string;
  namespace: string;
  success: boolean;
  output: string;
}

export interface RmResult extends ActionResult {
  purged: boolean;
}

export interface CreateResult {
  name: string;
  contractPath: string;
  profile: string;
  source: string;
}

export interface BuildResult {
  name: string;
  namespace: string;
  success: boolean;
  output: string;
  image: string | null;
}

export interface AppBuildStatusPayload {
  buildRequired: boolean;
  status: string;
  jobName?: string;
  sourceType?: "image" | "git" | "local" | "unknown";
  imageConfigured?: boolean;
  imagePlaceholder?: boolean;
  deployable?: boolean;
  repoConfigured?: boolean;
  reason?: string;
  warnings?: string[];
}

export interface LogsPayload {
  name: string;
  namespace: string;
  pod: string | null;
  container: string | null;
  lines: string[];
}

export interface PodResult {
  name: string;
  namespace: string;
  pod: string | null;
}

export interface DescribeResult {
  name: string;
  namespace: string;
  pod: string | null;
  description: string;
}

export interface UrlResult {
  name: string;
  url: string | null;
}

// ── Project types ──────────────────────────────────────────────────────

export interface ProjectServiceMode {
  mode: "shared" | "dedicated" | "none";
}

export interface ProjectInfo {
  name: string;
  displayName?: string | null;
  description?: string | null;
  namespace: string;
  scope: "project" | "platform";
  contract: string;
  apps: string[];
  services: Record<string, string>;
  quotas?: Record<string, string> | null;
  telemetry?: { metrics?: boolean; logs?: boolean; tracing?: boolean } | null;
  warnings: string[];
  status: AppStatus;
  live: LiveResources;
}

export interface ProjectStatusPayload {
  name: string;
  namespace: string;
  scope: string;
  contract: string;
  apps: string[];
  warnings: string[];
  deployments: LiveDeployment[];
  pods: LivePod[];
  services: LiveService[];
  ingresses: LiveIngress[];
  pvcs: LivePvc[];
  status: AppStatus;
}

export interface ProjectListItem {
  name: string;
  scope?: string | null;
  projectName?: string | null;
  creationTimestamp?: string | null;
}

export interface ProjectListPayload {
  items: ProjectListItem[];
  warnings: string[];
}

export interface ProjectContractReference {
  name: string;
  contractPath: string;
}

// ── Service types ─────────────────────────────────────────────────────

export type ServiceCategory = "database" | "cache" | "storage" | "messaging" | "auth";

export interface ServiceInfoPayload {
  name: string;
  projectName: string;
  namespace: string;
  category: ServiceCategory;
  label: string;
  icon: string;
  mode: "shared" | "dedicated";
  connectionVars: string[];
  warnings: string[];
  status: "running" | "degraded" | "not_deployed" | "configured" | "unknown";
  connection: {
    host?: string;
    port?: number;
    secretName?: string;
    internalUrl?: string;
    clusterIP?: string;
    database?: string;
    endpoint?: string;
    bucket?: string;
  };
  config: Record<string, unknown>;
  resources: {
    requests?: { cpu?: string; memory?: string };
    limits?: { cpu?: string; memory?: string };
  };
  storage: string | null;
  image: string | null;
  pods: {
    name: string;
    phase: string;
    ready: boolean;
    restarts: number;
  }[];
  attachedApps: string[];
  allApps: string[];
}

export interface ServiceActionResult {
  success: boolean;
  error?: string;
  service?: string;
  project?: string;
  app?: string;
  alias?: string;
  attachedApps?: string[];
  contractPath?: string;
  mode?: string;
}

export interface AttachedService {
  service: string;
  as?: string;
}

export interface AppMetricsPayload {
  name: string;
  namespace: string;
  warnings: string[];
  pods: { name: string; cpu: string; memory: string }[];
  totals: { cpu: string; memory: string };
  resources: {
    requests: Record<string, string>;
    limits: Record<string, string>;
  };
  restarts: number;
  uptime: string | null;
}

export interface AppHealthPayload {
  name: string;
  namespace: string;
  healthPath: string;
  warnings: string[];
  healthy: boolean | null;
  podConditions: {
    pod: string;
    phase: string;
    ready: boolean;
    containersReady: boolean;
    message: string | null;
  }[];
  probes: {
    readiness: { path?: string; port?: number; periodSeconds?: number } | null;
    liveness: { path?: string; port?: number; periodSeconds?: number } | null;
  };
}

// ── Topology types ───────────────────────────────────────────────────

export type Exposure = "public" | "internal" | "none";

export interface TopologyNode {
  id: string;
  type: "app" | "service";
  exposure?: Exposure;
  status: AppStatus;
  mode?: "shared" | "dedicated";
  ingress?: string;
  port?: number;
  attachedServices?: string[];
  dependsOn?: string[];
}

export interface TopologyEdge {
  from: string;
  to: string;
  type: "attached-service" | "depends-on";
}

export interface TopologyData {
  project: string;
  namespace: string;
  nodes: TopologyNode[];
  edges: TopologyEdge[];
}

/** A successful deployment that can be restored. */
export interface AppRevision {
  revision: number;
  image: string;
  actor: string | null;
  createdAt: string;
  restoredFrom: number | null;
}

export interface AppHook {
  name: string;
  enabled: boolean;
  /** An app built from Git follows its pushes, the others take the images of a CI. */
  accepts: "push" | "image";
  createdBy?: string | null;
  createdAt?: string;
  lastCallAt?: string | null;
}

export interface AppRevisionsPayload {
  name: string;
  revisions: AppRevision[];
}

/** Something that an app declares, and that a deployment would refuse to miss. */
export interface RequirementProblem {
  app?: string;
  service: string;
  reason: "service" | "value" | "custom";
  variable?: string;
  source?: string;
  key?: string;
}

export interface ServiceConnection {
  service: string;
  /** The project has this service. */
  available: boolean;
  connected: boolean;
  /** Values that the service provides. */
  values: string[];
  variables: { name: string; value: string; source?: string; key?: string }[];
  problems: RequirementProblem[];
  hints: { variable: string; provided: boolean }[];
  inLogs: boolean;
  suggested: boolean;
  proposal: { name: string; value: string }[];
}

export interface AppConnections {
  name: string;
  project: string | null;
  verified: boolean;
  services: ServiceConnection[];
}
