export type SourceType = "image" | "git" | "local";

export interface ContractDraftInput {
  name: string;
  /** Sets the namespace, and refuses a name already used in the project. */
  projectName?: string;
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
