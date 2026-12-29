# GEMINI.md - PaaS Project Context

This project is a self-hosted, multi-tenant Platform-as-a-Service (PaaS) based on K3s and Traefik, with OVHcloud as target provider. It follows a contract-driven deployment model where projects are isolated by Kubernetes namespaces.

## Project Structure

- `cli/`: Go-based command-line interface for platform management.
- `dashboard/`: Next.js (TypeScript) web interface for visualizing and managing the platform.
- `infra/`: Infrastructure as Code and platform configuration.
  - `terraform/`: Infrastructure provisioning (OVHcloud staging to come, see ADR-0014).
  - `k3s/`: Kubernetes manifests organized by `base`, `ops`, and `projects`.
  - `scripts/`: Python-based renderers for manifests and Bash-based deployment scripts.
  - `platform-contract/`: JSON schemas defining the contract for projects and applications.
- `docs/`: Comprehensive documentation including ADRs, architecture blueprints, and operational runbooks.

## Technologies

- **Languages**: Go (CLI), TypeScript (Dashboard), Python (Infra Renderers), Bash (Scripts), HCL (Terraform).
- **Frontend**: Next.js 15, React 19, TailwindCSS, Lucide Icons.
- **Infrastructure**: K3s, Traefik (Ingress), OVHcloud (planned).
- **Security**: Keycloak (Identity), NetworkPolicies (Isolation).

## Development Workflows

### CLI
- **Build**: `cd cli && make build`
- **Test**: `cd cli && make test`
- **Note**: The CLI embeds scripts from `infra/` using `rsync` during the build process (`make embed-sync`).

### Dashboard
- **Install**: `cd dashboard && npm install`
- **Development**: `cd dashboard && npm run dev`
- **Build**: `cd dashboard && npm run build`
- **Test**: `cd dashboard && npm run test` (Vitest) or `npm run test:e2e` (Playwright).

### Infrastructure & Deployment
- **Contract Validation**: Platform uses contracts defined in `infra/platform-contract/`.
- **Manifest Rendering**: Python scripts in `infra/scripts/platform/` render project/app bundles from contracts.
- **Applying Changes**:
  - `infra/scripts/deploy/apply-project.sh <project_name>`: Apply a specific project.
  - `infra/scripts/deploy/apply-all-projects.sh`: Reconcile all projects.
- **Terraform**: Managed in `infra/terraform/`.

## Key Architecture Decisions (ADRs & P1 Roadmap)

- **Auth Unified Identity**: The dashboard API strictly enforces identity via `requireIdentity()`. This unifies NextAuth cookies, Keycloak OIDC Bearer tokens, and fallback static tokens for break-glass operations.
- **CLI Architecture (Option B -> Option A)**: Currently, the CLI acts as a "local-operator" tool executing local Bash/Python scripts against the Kubeconfig. The long-term P1 roadmap (Option A) is to refactor the CLI into a true "remote-first" API client that exclusively communicates with the Dashboard API via OIDC Bearer tokens. For now, `paas auth login --oidc` is supported but operations run locally.
- **Theme Rollbackability**: Themes are generated and compiled into the Keycloak image. In the future (P1), theme deployment should be made fully transactional with automated e2e login verification and rollback if the new theme is missing from the image.


- **Isolation**: Each project MUST have its own Kubernetes namespace.
- **Contract-First**: Changes to project deployments should be driven by updates to their respective contracts or the rendering logic.
- **Documentation**: Significant architectural decisions MUST be documented in `docs/architecture/` as ADRs.
- **Validation**: All project manifests must be validated against schemas before deployment using `infra/scripts/deploy/validate-all-projects.sh`.

## Operational Priorities

1.  **Safety**: Never bypass platform-level secrets or network policies.
2.  **Auditability**: Maintain the repository as the Source of Truth for the cluster state.
3.  **Stability**: Use the smoke tests in `infra/scripts/ci/` or `infra/scripts/smoke/` to verify deployments.
