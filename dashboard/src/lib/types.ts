export interface AppContract {
  name: string;
  namespace: string;
  image: string;
  port: number;
  healthPath: string;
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
  deploymentStrategy?: { type: string };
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
  url: string | null;
  profile: "default" | "nginx";
  contractPath: string;
}
