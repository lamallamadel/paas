# ADR-0013 — Control Plane Refoundation and Legacy CLI Containment

## Status

Accepted — Partially Implemented

## Context

The PaaS was bootstrapped with a CLI-first architecture.

The current execution path is:

Browser
→ Dashboard Next.js
→ Next.js API routes
→ TypeScript wrapper
→ paas.sh
→ paas_json.py / Python renderers
→ kubectl / kustomize
→ k3s cluster

This was acceptable for bootstrap speed, but it is now being used as a product control-plane.

The Dashboard also embeds generated runtime assets under:

infra/k3s/projects/platform-dashboard/runtime/

Those assets are generated from canonical sources such as:

infra/scripts/paas/
infra/scripts/platform/
infra/platform-contract/

via:

infra/k3s/projects/platform-dashboard/sync-runtime-assets.sh

The runtime copy is therefore not an independent source of truth.

## Problem

The current design has crossed its safe boundary.

Main issues:

1. Dashboard API routes can drive shell execution.
2. Shell calls Python scripts and kubectl.
3. Runtime assets can drift from canonical source files.
4. Product state can be written in the Dashboard runtime filesystem.
5. CLI, Dashboard and scripts do not share a stable product API.
6. Kubernetes access is split between direct kubectl wrappers and paas.sh.
7. Operations are not represented as durable typed operations.

The recent namespace failure is a symptom of this larger control-plane boundary problem.

## Decision

ADR-0002 is reclassified as a bootstrap-phase design.

The target product architecture is:

Dashboard
→ PaaS Control Plane API
→ Operation / Reconciler layer
→ Kubernetes / Keycloak / Secrets adapters

The CLI product path must consume the same control-plane API.

Legacy scripts remain temporarily supported only for:

- bootstrap
- local admin
- migration adapter
- emergency fallback

They are no longer the target product execution model.

## Architectural Rules

1. Dashboard must not directly execute shell commands for new product features.
2. CLI and Dashboard must converge on the same API contract.
3. Runtime assets are generated artifacts, not source of truth.
4. No durable product state may live only in Dashboard runtime storage.
5. Kubernetes access must be centralized behind one adapter.
6. Auth, RBAC and audit must be enforced at the control-plane boundary.
7. Every mutating product action must become a typed operation.

## Target Architecture

Dashboard Next.js
→ Control Plane API
→ Operation Worker / Reconciler
→ Adapters:
  - Kubernetes
  - Keycloak
  - Git / contracts
  - Secrets
  - Registry
  - Themes

## Migration Plan

### Phase 0 — Contain Legacy

- Mark Dashboard-to-paas.sh execution as legacy.
- Forbid new direct shell execution from Dashboard API routes.
- Mark runtime/ as generated.
- Add CI checks for runtime drift.
- Keep existing flows operational.

### Phase 1 — Introduce Control Plane Skeleton

Create a minimal control-plane service exposing:

- GET /health
- POST /v1/operations
- GET /v1/operations/{id}
- POST /v1/contracts/validate

Initial implementation may still call legacy validators internally.

### Phase 2 — Migrate Non-Cluster Operations

Move first:

- contract validation
- contract drafting
- app/project contract composition
- theme validation

### Phase 3 — Migrate Cluster Read Operations

Move behind a Kubernetes adapter:

- status
- events
- logs
- metrics
- topology
- manifests

### Phase 4 — Migrate Mutations

Move into typed operations:

- create app
- deploy app
- build app
- restart app
- attach service
- detach service
- sync Keycloak
- sync themes

### Phase 5 — Reconciler / CRD Evaluation

Evaluate Kubernetes-native desired-state resources:

- PlatformProject
- PlatformApp
- PlatformServiceBinding
- PlatformTheme

## Legacy Containment

Until migration is complete:

- infra/scripts/paas/ remains the canonical legacy implementation.
- runtime/scripts/paas/ must be generated only by sync-runtime-assets.sh.
- any runtime drift must fail CI.
- dashboard/src/lib/paas-cli.ts is the only allowed legacy shell bridge.
- no new API route may import child_process.
- no new API route may execute kubectl directly unless explicitly approved.

## Consequences

Positive:

- reduces runtime/script drift bugs
- gives Dashboard and CLI a shared product contract
- enables durable operation status
- makes audit and RBAC consistent
- keeps existing bootstrap investment usable

Negative:

- introduces a new control-plane boundary
- requires migration work
- legacy and new paths will coexist temporarily
- Bash must stop receiving new product logic

## Final Position

The current Dashboard-to-CLI model was useful for bootstrap.

It is no longer acceptable as the long-term product architecture.

The PaaS must move from:

Dashboard that drives scripts

to:

Dashboard and CLI that consume a governed control-plane.


## Implementation Status

Accepted and partially implemented.

Implemented as in control-plane refoundation commits up to:

- `eeac534` — add durable typed operations
- `8670886` — add operation mode to mutations
- `8eba09f` — add operations history
- `8f65ffe` — add async operations worker
- `1bd4de5` — support async operation mode in Dashboard
- `13cae37` — run operations worker with Dashboard in K3s
- `090ebd4` — enable async Dashboard operations in K3s
- `a8072b4` — check Dashboard operations worker manifest in CI
- `0d87097` — add Dashboard operations worker runtime smoke
- `2bb7271` — add Dashboard worker operation flow smoke
- `9d0a7e6` — add Dashboard worker post-deploy smoke
- `cfef2ff` — harden Dashboard health probes
- `b835715` — persist Dashboard operations on PVC

Completed:

- Control-plane HTTP service exists.
- OpenAPI surface exists for apps, projects, platform, contracts, services, build, logs, manifests, topology, themes and operations.
- Dashboard API routes for migrated surfaces call the control-plane instead of shelling directly.
- Dashboard API routes no longer import `child_process`.
- Dashboard API routes no longer import or call `kubectlJson`.
- Boundary check enforces no direct kubectl adapter usage in `dashboard/src/app/api`.
- Runtime script drift check is enforced.
- Control-plane smoke coverage exists for migrated endpoints.
- Dashboard build passes in normal and async operation modes.
- Durable typed operation records exist.
- Operation create/get/list endpoints exist.
- Mutating app, project, service and platform actions can return operation envelopes.
- Dashboard displays durable operation summaries.
- Dashboard exposes an operations history page.
- Dashboard polls operation status for pending operations.
- Async operation execution exists through `execution: "async"` / `async: true`.
- `operations-worker.py` reconciles accepted operations.
- K3s Dashboard runtime runs `paas-control-plane-operations-worker` as a sidecar.
- Dashboard K3s runtime uses `PAAS_DASHBOARD_OPERATION_EXECUTION=async`.
- Dashboard and worker share a PVC-backed operations store mounted at `/operations`.
- Worker runtime files are packaged through generated runtime ConfigMaps and copied by the initContainer.
- `platform-dashboard-operations` PVC provides V0 persistence for operation records.
- `PAAS_OPERATIONS_DIR=/operations` points the operation store to the PVC mount.
- The Dashboard Deployment uses `strategy.type=Recreate` to avoid RWO PVC rolling-update conflicts.
- CI validates the rendered worker manifest.
- Post-deploy runtime smokes validate the worker in a real K3s cluster.
- Operation flow smoke validates `accepted -> succeeded` on the real cluster.
- Operation persistence smoke validates that an operation remains readable after a Dashboard rollout restart.
- Dashboard health probes were hardened with `startupProbe` and less aggressive readiness/liveness thresholds.

Runtime validation evidence:

```text
paas-dashboard ready=true restarts=0
paas-control-plane-operations-worker ready=true restarts=0
worker runtime import OK
operation accepted -> succeeded
operation persisted across rollout
result.status=ok
post-deploy smoke OK
```

Post-deploy validation commands:

```bash id="bppxnq"
infra/scripts/ci/check-platform-dashboard-worker-post-deploy.sh
infra/scripts/ci/check-platform-dashboard-worker-operation-persistence.sh
```

Partially completed:

- The operation model exists and is active, with PVC-backed V0 persistence for pod replacement.
- The worker/reconciler exists, but it is currently packaged as a Dashboard sidecar rather than a standalone control-plane worker Deployment.
- Control-plane functionality exists as Python modules and HTTP service, but the product boundary is not yet a fully independent deployed control-plane service.
- Dashboard and control-plane are converging, but CLI convergence is not complete.
- Keycloak/theme synchronization as reconciled typed operations is not complete.

Not completed:

- CLI has not fully converged on the control-plane API.
- Durable operation storage is not yet backed by database or external-store semantics beyond the current PVC V0.
- Multi-worker leasing/locking is not implemented.
- Kubernetes-native CRD evaluation is not implemented.
- A dedicated control-plane image and standalone worker Deployment are not implemented.
- Authenticated browser-to-Dashboard end-to-end smoke for real UI-triggered operations is not implemented.
- Legacy `paas.sh`, `paas_json.py`, `dashboard/src/lib/paas-cli.ts`, and `dashboard/src/lib/kubectl.ts` remain as legacy/runtime adapters, not product API route entrypoints.

Current interpretation:

This ADR is no longer merely proposed and no longer blocked on durable operations or a worker/reconciler V0.

Its containment, endpoint-migration, durable operation and K3s async worker phases are implemented and validated.

The full target architecture remains partially implemented until CLI convergence, durable database/external operation storage, standalone control-plane deployment, operation locking and CRD/reconciler evaluation are completed.
