# ADR-0013 — Control Plane Refoundation and Legacy CLI Containment

## Status

Accepted — Partially Implemented. The dashboard only uses the control plane. After `paas login`, the CLI calls the API of the dashboard with the account of the person; `config`, `services`, `create` and `run` still need the local mode, which runs `paas.sh`.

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

Accepted and implemented through the control-plane refoundation, async operations, Postgres operation store, dedicated control-plane API and DB-backed multi-worker worker phases.

Implemented as of commits up to:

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
- `4d47d02` — record operations PVC persistence
- `f16cdc9` — add operation locking lease V0
- `b3edfe8` — recover stale operation locks
- `bcfd536` — run operations worker as standalone deployment
- `c435e1d` — allow Dashboard worker Postgres connectivity
- `527b855` — add dedicated worker image
- `5658e6c` — add Postgres operation store backend
- `20b1bea` — run control-plane API with Postgres operations store
- `8fe5e1c` — enable Postgres-backed multi-worker operations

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
- Dedicated control-plane image exists as `ghcr.io/lamallamadel/paas-control-plane:dev`.
- Dedicated Dashboard image remains separate as `ghcr.io/lamallamadel/paas-dashboard:dev`.
- K3s runs a standalone `paas-control-plane` Deployment and internal Service on port `8787`.
- Dashboard uses `PAAS_CONTROL_PLANE_URL=http://paas-control-plane.platform-dashboard.svc.cluster.local:8787`.
- Dashboard remains an HTTP client of the control-plane and does not carry the Postgres operation-store driver.
- K3s runs `paas-control-plane-operations-worker` as a standalone Deployment.
- Worker runtime files are packaged through generated runtime ConfigMaps and copied by the initContainer.
- Dashboard K3s runtime uses `PAAS_DASHBOARD_OPERATION_EXECUTION=async`.
- Postgres operation store backend exists behind `PAAS_OPERATION_STORE_BACKEND=postgres`.
- Active K3s control-plane API and worker use `PAAS_OPERATION_STORE_BACKEND=postgres`.
- Active operation table is `paas_operations`.
- `pg8000` is available in the control-plane image.
- `paas-dashboard-postgres-secret` mirrors the required Postgres credentials into the `platform-dashboard` namespace.
- DB-backed operation leasing records `leaseWorkerId`, `leaseAcquiredAt` and `leaseReleasedAt`.
- Stale-lock recovery exists for operation leases.
- Multi-worker production semantics are enabled with `paas-control-plane-operations-worker` replicas set to `2`.
- Control-plane API and worker no longer mount the RWO `/operations` PVC in Postgres mode.
- The legacy `platform-dashboard-operations` PVC may still exist, but it is no longer the active operation store for control-plane API or worker.
- Exact-once DB claim behavior is validated by a concurrent Postgres operation-store smoke.
- Multi-worker semantics are validated by a real cluster smoke creating multiple async operations and verifying DB-backed final states and lease ownership.
- Postgres persistence is validated across control-plane and worker rollout restarts.
- Control-plane Postgres E2E smoke validates Dashboard pod -> control-plane API -> Postgres store -> worker reconciliation.
- Dashboard health probes were hardened with `startupProbe` and less aggressive readiness/liveness thresholds.

Runtime validation evidence:

    paas-control-plane ready=true restarts=0
    paas-control-plane-operations-worker replicas=2 ready=true restarts=0
    paas-dashboard ready=true restarts=0
    worker runtime import OK
    worker postgres driver pg8000 OK
    CONTROL_PLANE_HEALTH_OK
    CONTROL_PLANE_POSTGRES_OPERATION_OK
    PG_DRIVER_OK pg8000
    TCP_OK postgres.platform-shared.svc.cluster.local 5432
    worker_replicas=2
    OK DB-backed multi-worker operation states are authoritative
    OK postgres operation store smoke
    OK platform-dashboard postgres operation persistence smoke
    OK operation persisted across control-plane/worker rollout

Post-deploy validation commands:

    infra/scripts/ci/check-platform-dashboard-control-plane-postgres.sh
    infra/scripts/ci/check-platform-dashboard-worker-multi-replica-postgres.sh
    infra/scripts/ci/check-platform-dashboard-postgres-operation-store.sh
    infra/scripts/ci/check-platform-dashboard-worker-operation-persistence.sh
    infra/scripts/ci/check-platform-dashboard-worker-runtime.sh
    infra/scripts/ci/check-platform-dashboard-postgres-connectivity.sh

Partially completed:

- Dashboard and control-plane are converged for migrated Dashboard API surfaces, but CLI convergence is not complete.
- Keycloak/theme synchronization exists as control-plane functionality and preview/sync surfaces, but is not yet fully modeled as reconciled typed operations.
- The operation store is DB-backed for the active K3s control-plane and worker path, but schema migration/versioning is still V1/simple and not yet managed by a formal migration tool.
- The legacy PVC object still exists in the namespace for compatibility/history, but it is no longer mounted by the active Postgres-backed control-plane API or worker.

Not completed:

- CLI has not fully converged on the control-plane API.
- Kubernetes-native CRD evaluation is not implemented.
- A Kubernetes-native reconciler/controller model is not implemented.
- Authenticated browser-to-Dashboard end-to-end smoke for real UI-triggered operations is not implemented.
- Formal database migration management for operation-store schema evolution is not implemented.
- Legacy `paas.sh` and `paas_json.py` remain present as transitional repo/runtime assets, but production control-plane modules no longer consume `legacy_runtime.py` or `script_runtime.py`; this is enforced by `control-plane/tests/check-no-legacy-runtime-consumers.sh` in repo validation.

Current interpretation:

This ADR is no longer merely proposed and is no longer blocked on durable operations, worker/reconciler V0, database-backed storage, dedicated control-plane image/API, standalone worker deployment, operation locking, or multi-worker production semantics.

Its containment, endpoint-migration, durable operation, async worker, Postgres operation store, dedicated control-plane API, standalone worker and DB-backed multi-worker phases are implemented and validated.

The full target architecture remains partially implemented until CLI convergence, Kubernetes-native CRD/reconciler evaluation, formal DB migration management, and remaining typed-operation expansion are completed.

## P0 Closure Addendum — Direct Control-Plane Execution

The P0 refoundation tranche is closed with the following state:

- dashboard web remains control-plane-only;
- readonly app/project routes are resolved directly by typed control-plane modules;
- app logs and logs-follow are resolved directly without `paas.sh`;
- app/project operation execution is resolved directly without `paas_json.py`;
- OpenAPI/server route drift is guarded;
- production imports of `legacy_runtime.py` and `script_runtime.py` are blocked by CI.

`paas.sh` and `paas_json.py` are not removed in this decision. They remain legacy transitional assets until a separate cleanup proves that no CLI, infra, generated runtime, or documentation dependency still requires them.
