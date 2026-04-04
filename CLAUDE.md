# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Self-hosted PaaS platform: Hetzner + K3s + Traefik, with contract-driven app deployment. Two main surfaces:

- **Infrastructure/IaC** (`infra/`, `.github/`, `docs/`) — Terraform, Kubernetes manifests, deployment scripts
- **Dashboard UI** (`dashboard/`) — Next.js 15 / React 19 / Tailwind CSS application with NextAuth + Keycloak OIDC

## Prerequisites

- Python 3.11+ with `pyyaml` and `jsonschema`: `python3 -m pip install pyyaml jsonschema`
- Terraform 1.x, kubectl (both expected in `~/bin`)
- Node.js for dashboard work

## Common Commands

### Dashboard
```bash
npm --prefix dashboard install
npm --prefix dashboard run build
npm --prefix dashboard run lint
```

### YAML & Manifest Validation
```bash
python3 infra/scripts/ci/check-yaml.py
bash infra/scripts/ci/check-kustomize-builds.sh
python3 infra/scripts/ci/check-projects-structure.py
python3 infra/scripts/ci/check-secret-governance.py
```

### App Contracts
```bash
bash infra/scripts/ci/check-app-contracts.sh
bash infra/scripts/paas/paas.sh validate <contract.app.yaml>
bash infra/scripts/paas/paas.sh render <contract.app.yaml>
bash infra/scripts/paas/paas.sh deploy <contract.app.yaml>
```

### Terraform
```bash
terraform -chdir=infra/terraform/environments/dev fmt -check -recursive
terraform -chdir=infra/terraform/environments/dev init -backend=false
HCLOUD_TOKEN=dummy-for-validate terraform -chdir=infra/terraform/environments/dev validate
```

### Shell Script Syntax
```bash
bash -n <script>.sh
```

### Full CI Locally
Run all checks from `AGENTS.md` lines 106–132 in order. CI is defined in `.github/workflows/repo-validation.yml`.

### Cluster Operations
```bash
bash infra/scripts/deploy/apply-project.sh <project-name>
bash infra/scripts/deploy/validate-project.sh <project-name>
bash infra/scripts/deploy/reconcile-dev.sh          # full cluster reconciliation
```

## Architecture

### Infrastructure (`infra/`)

- `terraform/environments/dev/` — Hetzner IaC (control plane, workers, networking)
- `k3s/base/` — platform primitives (policies, resource limits)
- `k3s/projects/` — per-project Kubernetes manifests (8 projects: platform-shared, platform-observability, platform-dashboard, project-pilot, project-ghost-registry, project-ghost-deployments, ghost-gateway, _template)
- `platform-contract/` — app contract schema, renderers (Python), examples
- `platform-auth/` — Keycloak realm configuration
- `scripts/paas/paas.sh` — main CLI entry point wrapping contract validation, rendering, and deployment
- `scripts/ci/` — all CI validation scripts
- `scripts/deploy/` — cluster deployment and validation
- `scripts/bootstrap/` — cluster initialization (K3s install, kubeconfig fetch)
- `secrets/` — Infisical catalog and sync scripts (secrets are never in-repo)

### Dashboard (`dashboard/`)

- Next.js 15 App Router with ~30 API routes wrapping the `paas.sh` CLI
- Auth: NextAuth 4.24 + Keycloak OIDC (required mode)
- Pages: app list, app detail, logs (WebSocket streaming), status, manifests, doctor, events, diff, create wizard
- Dockerized (Alpine Node 22 with kubectl + Python bundled)
- Its own app contract: `dashboard/app-contract.yaml`
- Docs: `docs/dashboard/README.md`, `docs/dashboard/DASHBOARD-ROADMAP.md`, `docs/dashboard/DASHBOARD-CHECKLIST.md`

### Key Design Principles

- **Contract-driven deployment**: apps are defined by YAML contracts, rendered to K8s manifests
- **Repo as source of truth**: all infra state is committed (except secrets and local env files)
- **Infisical as secret authority**: secrets never stored in repo, synced via catalog
- **Project isolation**: each project gets its own namespace with quotas and network policies

## Non-Obvious Caveats

- `terraform init -backend=false` is required locally (no real backend configured)
- `HCLOUD_TOKEN=dummy-for-validate` needed for `terraform validate` (variable required but unused)
- `check-projects-structure.py` warns for `platform-observability` and `platform-shared` (expected, not a failure)
- `check-yaml.py` only validates under `infra/k3s/**` and `.github/workflows/**`
- `check-forbidden-tracked-files.sh` fails if `.kube/`, `.terraform/`, `*.tfstate`, or `kubeconfig*` are tracked
- `validate-project.sh` defaults kubeconfig to `.kube/paas-dev-k3s.yaml` and expects HTTP 401 for ghost-registry/ghost-deployments, 200 for others
- Local kubeconfig: `.kube/paas-dev-k3s.yaml` (never commit)
- `infra/bootstrap/dev-inventory.env` must exist locally and stay untracked
- Dashboard docs may lag behind code — use source tree as ground truth

## Key References

- `AGENTS.md` — validation workflows and development guidance
- `docs/architecture/ADR-*.md` — 8 Architecture Decision Records
- `docs/architecture/PLATFORM-STATE.md` — implementation status matrix
- `docs/architecture/PLATFORM-BLUEPRINT.md` — architecture principles
- `docs/architecture/PLATFORM-ROADMAP.md` — 5-phase delivery plan
- `infra/platform-contract/README.md` — app contract specification
