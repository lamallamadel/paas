# ADR-0013 — Control Plane Refoundation and Legacy CLI Containment

## Status

Proposed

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
