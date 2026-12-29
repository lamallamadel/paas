# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Self-hosted PaaS platform: K3s + Traefik, moving to OVHcloud (ADR-0014), with contract-driven app deployment. Three main surfaces:

- **Infrastructure/IaC** (`infra/`, `.github/`, `docs/`) — Terraform, Kubernetes manifests, Python renderers, deployment scripts
- **Dashboard UI** (`dashboard/`) — Next.js 15 / React 19 / Tailwind CSS 4 application with NextAuth + Keycloak OIDC
- **CLI** (`cli/`) — Go binary wrapping `paas.sh` with `topic:action` command pattern (e.g., `apps:info`, `projects:deploy`)

## Prerequisites

- Python 3.11+ with `pyyaml` and `jsonschema`: `python3 -m pip install pyyaml jsonschema`
- kubectl, and Terraform 1.x once the staging environment exists — both expected in `~/bin` on `PATH`
- Node.js 22+ for dashboard work
- Go 1.22+ for CLI work

## Commands

### Dashboard

```bash
npm --prefix dashboard install        # install deps
npm --prefix dashboard run build      # production build
npm --prefix dashboard run lint       # ESLint
npm --prefix dashboard run dev        # dev server on :3000
npm --prefix dashboard run test       # Vitest unit tests
npm --prefix dashboard run test:watch # Vitest watch mode
npm --prefix dashboard run test:e2e   # Playwright E2E tests
```

Unit tests: `dashboard/src/lib/__tests__/*.test.ts`
E2E tests: `dashboard/e2e/*.spec.ts`

### Go CLI

```bash
make -C cli build       # build binary (runs embed-sync first)
make -C cli test        # go test ./...
make -C cli vet         # go vet ./...
make -C cli embed-sync  # sync infra scripts into cli/internal/embedded/
make -C cli clean       # remove binary + embedded dir
```

For quick iteration without `make`: `cd cli && go build ./...`

### App Contracts (validate → render → deploy)

```bash
bash infra/scripts/ci/check-app-contracts.sh                    # CI: validate + render all examples
bash infra/scripts/paas/paas.sh validate <contract.app.yaml>    # validate single contract
bash infra/scripts/paas/paas.sh render <contract.app.yaml>      # render K8s manifests
bash infra/scripts/paas/paas.sh deploy <contract.app.yaml>      # deploy to cluster
```

### YAML & Manifest Validation

```bash
python3 infra/scripts/ci/check-yaml.py                # validates infra/k3s/** and .github/workflows/**
bash infra/scripts/ci/check-kustomize-builds.sh        # kubectl kustomize on all projects
python3 infra/scripts/ci/check-projects-structure.py   # project dir structure
python3 infra/scripts/ci/check-secret-governance.py    # secret handling
bash infra/scripts/ci/check-forbidden-tracked-files.sh # no .kube/, .terraform/, *.tfstate tracked
bash infra/scripts/ci/check-paas-json.sh               # JSON contract compliance
```

### Shell Script Syntax

```bash
bash -n <script>.sh
```

### Full CI Locally

The CI pipeline (`.github/workflows/repo-validation.yml`) runs in this order:

1. `check-forbidden-tracked-files.sh`
2. `check-yaml.py`
3. `check-app-contracts.sh`
4. `check-paas-json.sh`
5. `npm --prefix dashboard ci && build && lint && test`
6. `check-projects-structure.py`
7. `check-secret-governance.py`
8. `check-kustomize-builds.sh`
9. Shell syntax checks (`bash -n`) on all deploy/bootstrap/CI scripts

Complete local commands listed in `AGENTS.md` lines 106–132.

### Cluster Operations

```bash
export KUBECONFIG=<path> PAAS_ENV=dev
bash infra/scripts/deploy/apply-project.sh <project-name>
bash infra/scripts/deploy/validate-project.sh <project-name>
bash infra/scripts/deploy/reconcile-dev.sh          # full cluster reconciliation
```

## Architecture

### Contract-Driven Deployment Pipeline

The core workflow: **YAML contract → Python validators → Python renderers → K8s manifests → kubectl apply**.

1. App/project contracts (`*.app.yaml`, `*.project.yaml`) define the desired state
2. Validators check contracts against JSON Schema (`infra/platform-contract/app-contract.schema.json`, `project-contract.schema.json`)
3. Renderers (`infra/scripts/platform/render-*.py`) generate individual K8s YAML files (namespace, deployment, service, ingress, configmap, PVCs, quotas, network policies, kustomization.yaml)
4. `paas.sh deploy` applies the rendered kustomization to the cluster

Project contracts can contain nested app definitions and service configurations (postgres, redis, s3, nats, keycloak). postgres, redis and nats are always `dedicated` (ADR-0016), keycloak and s3 always `shared`. `s3` is a bucket at OVHcloud, never a server in the cluster (ADR-0015).

### Infrastructure (`infra/`)

- `terraform/environments/staging/` — OVHcloud servers, network, firewall and buckets (ADR-0014)
- `k3s/base/` — platform primitives (policies, resource limits)
- `environments/` — settings of dev and staging (domain, API address, secret catalog)
- `k3s/environments/` — Kustomize overlays for everything that differs from dev
- `k3s/projects/` — per-project Kubernetes manifests (platform-shared, platform-observability, platform-dashboard, project-pilot, project-ghost-registry, project-ghost-deployments, ghost-gateway, _template)
- `platform-contract/` — contract schemas, renderers (Python), examples
- `platform-auth/` — Keycloak realm configuration
- `scripts/paas/paas.sh` — main CLI entry point (~1650 lines), wraps validate/render/deploy + 40+ subcommands, all non-interactive commands support `--output json`
- `scripts/paas/paas_json.py` — JSON output generators called by paas.sh
- `scripts/ci/` — CI validation scripts
- `scripts/deploy/` — cluster deployment and validation
- `scripts/bootstrap/` — cluster initialization (K3s install, kubeconfig fetch)
- `secrets/` — Infisical catalog and sync scripts (secrets are never in-repo)

### Dashboard (`dashboard/`)

- Next.js 15 App Router with ~30 API routes that call `paas.sh` via `spawnSync`
- Auth: NextAuth 4.24 + Keycloak OIDC (required mode)
- `src/lib/paas-cli.ts` — server-side wrapper: calls `paas.sh` with `--output json` and parses results into typed payloads
- `src/lib/runtime-config.ts` — resolves paths via env vars: `PAAS_REPO_ROOT`, `PAAS_SCRIPT_PATH`, `PAAS_CONTRACTS_DIR`, `PAAS_K8S_AUTH_MODE`, `PAAS_KUBECONFIG_PATH`
- `src/lib/contracts.ts` — scans contract files on disk, resolves by name
- `src/lib/kubectl.ts` — `kubectlJson` wrapper for direct cluster queries
- Pages: app list, app detail (overview, deployments, observability, events, manifests, diff, doctor, settings), project views (overview, topology, apps, services, status, events, diff, doctor, settings), create wizard
- Observability: first-party UX querying Prometheus/Loki internally via server-side API routes (no Grafana exposure)
- Dockerized: Alpine Node 22 multi-stage build with kubectl + Python bundled
- Its own app contract: `dashboard/app-contract.yaml`

### Go CLI (`cli/`)

- `main.go` — entry point, routes to legacy `paas.sh` passthrough or new Go dispatch
- `internal/commands.go` — `topic:action` dispatch: `dispatchApps`, `dispatchProjects`, `dispatchServices`, `dispatchConfig`, `dispatchContext`
- `internal/exec.go` — `RunPaasCapture` (captures JSON output) and `RunPaasPassthrough` (interactive/streaming)
- `internal/output.go` — formatters for each command output (FormatPs, FormatAppInfo, FormatTopology, etc.)
- `internal/resolve.go` — scans contract files by suffix (`.app.yaml`, `.project.yaml`), matches by `name:` field
- `internal/topology.go` — project contract parser (line-by-line YAML, no yaml library) for topology/env commands
- `internal/config.go` — reads/writes env vars in contract YAML (line-by-line parsing)
- `internal/embedded/` — generated directory synced from infra scripts via `make embed-sync`
- No external Go dependencies (pure stdlib)
- Build injects version/commit via ldflags; cross-platform releases via GoReleaser

### Domain Convention

Staging uses `*.paas.vercite.ai` (ADR-0014): never hardcode a domain, read `PAAS_DOMAIN`. All dev hostnames use `*.dev.local` per ADR-0006 (e.g., `dashboard.dev.local`, `auth.dev.local`, `pilot.dev.local`).

## Non-Obvious Caveats

- `check-projects-structure.py` warns for `platform-observability` and `platform-shared` (expected, not a failure)
- `check-yaml.py` only validates under `infra/k3s/**` and `.github/workflows/**`
- `check-forbidden-tracked-files.sh` fails if `.kube/`, `.terraform/`, `*.tfstate`, or `kubeconfig*` are tracked
- `validate-project.sh` expects HTTP 401 for ghost-registry/ghost-deployments, 200 for others
- No command guesses its cluster: pass a kubeconfig path or set `KUBECONFIG`. The personal `kubectl` configuration is never used silently (checked by `infra/scripts/ci/test_cluster_selection.py`). Never commit a kubeconfig
- `PAAS_ENV` (`dev` or `staging`) is mandatory for the scripts that apply manifests or secrets, and must match the `kube-system/paas-environment` ConfigMap of the cluster
- `install-k3s.sh` takes the servers from `terraform output -json cluster`; that file stays untracked (see `docs/operations/STAGING.md`)
- The Go CLI has no yaml library — it parses YAML line-by-line. When modifying contract structure, verify both the Python validators/renderers and the Go CLI parser handle the changes
- Dashboard API routes run server-side and call `paas.sh` via `spawnSync` — the dashboard container must have bash, python3, kubectl, and the infra scripts available
- Dashboard docs may lag behind code — use source tree as ground truth

## Key References

- `AGENTS.md` — validation workflows, fast-path by repo area, full CI checklist
- `docs/architecture/ADR-*.md` — Architecture Decision Records
- `docs/architecture/PLATFORM-STATE.md` — implementation status matrix
- `docs/architecture/PLATFORM-BLUEPRINT.md` — architecture principles
- `docs/architecture/PLATFORM-ROADMAP.md` — 5-phase delivery plan
- `infra/platform-contract/README.md` — app contract specification
