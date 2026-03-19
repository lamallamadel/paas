import yaml from "js-yaml";

export interface ContractDraftInput {
  name: string;
  profile: "default" | "nginx";
  image: string;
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

  const draft: Record<string, unknown> = {
    name,
    namespace: `project-${name}`,
    scope: "project",
    image: input.image || "nginx:1.27",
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
