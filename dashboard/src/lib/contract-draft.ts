import yaml from "js-yaml";

export type SourceType = "image" | "git" | "local";

export interface ContractDraftInput {
  name: string;
  profile: "default" | "nginx";
  sourceType?: SourceType;
  image: string;
  repo?: string;
  ref?: string;
  dockerfile?: string;
  context?: string;
  registry?: string;
  port?: string;
  host?: string;
  replicas?: string;
  cpuRequest?: string;
  cpuLimit?: string;
  memoryRequest?: string;
  memoryLimit?: string;
}

export function buildContractDraft(input: ContractDraftInput) {
  const name = input.name || "<app-name>";
  const profile = input.profile || "default";
  const port = Number(input.port || (profile === "nginx" ? "80" : "8080"));
  const host = input.host || `${name}.dev.local`;
  const replicas = Number(input.replicas || "1");

  const sourceType = input.sourceType || "image";
  const imageValue =
    sourceType === "git" ? "<will-be-set-by-build>" : input.image || "nginx:1.27";

  const draft: Record<string, unknown> = {
    name,
    namespace: `project-${name}`,
    scope: "project",
    image: imageValue,
    replicas,
    containerName: "app",
    port,
    service: {
      port,
    },
    resources: {
      requests: {
        cpu: input.cpuRequest || "100m",
        memory: input.memoryRequest || "128Mi",
      },
      limits: {
        cpu: input.cpuLimit || "500m",
        memory: input.memoryLimit || "512Mi",
      },
    },
    healthPath: "/",
    readinessProbe: {
      httpGet: {
        path: "/",
        port,
      },
    },
    livenessProbe: {
      httpGet: {
        path: "/",
        port,
      },
    },
    ingress: {
      host,
      className: "traefik",
    },
  };

  if (sourceType === "git") {
    const source: Record<string, string> = {
      type: "git",
      repo: input.repo || "",
      ref: input.ref || "main",
      dockerfile: input.dockerfile || "Dockerfile",
      context: input.context || ".",
      registry: input.registry || "",
    };
    draft.source = source;
  } else if (sourceType === "local") {
    const source: Record<string, string> = { type: "local" };
    if (input.dockerfile && input.dockerfile !== "Dockerfile")
      source.dockerfile = input.dockerfile;
    if (input.registry) source.registry = input.registry;
    draft.source = source;
  }

  if (profile === "nginx") {
    draft.extraVolumes = [
      { name: "nginx-cache", emptyDir: {} },
      { name: "nginx-run", emptyDir: {} },
    ];
    draft.extraVolumeMounts = [
      { name: "nginx-cache", mountPath: "/var/cache/nginx" },
      { name: "nginx-run", mountPath: "/run" },
    ];
  }

  return draft;
}

export function buildContractYaml(input: ContractDraftInput): string {
  return yaml.dump(buildContractDraft(input), {
    lineWidth: 120,
    noRefs: true,
  });
}
