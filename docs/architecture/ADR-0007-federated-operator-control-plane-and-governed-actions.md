# ADR-0007 — Federated operator control plane and governed platform actions

## Status
Accepted

## Context
The Federal Console already exposes repo-first platform reality through federated modules and cluster-backed dashboard APIs. However, the previous UX for shared platform modules was too close to a debug surface:
- raw JSON dumps
- weak operator prioritization
- no global health synthesis
- no operator guidance layer
- no governed execution path from platform insights to platform action

At the same time, the platform doctrine remains unchanged:
- repo-first only
- no live cluster patching outside governed APIs
- no runtime drift
- Model C preserved: federation through the dashboard
- identity and RBAC remain aligned with ADR-0003 and ADR-0004
- console UX remains aligned with ADR-0005
- operator interfaces remain exposed via the dev-local hostname model from ADR-0006

The next step is not to redesign the architecture, but to harden the operator surface so that the dashboard becomes a true federated control plane UI.

## Decision
We standardize the Federal Console around a federated operator control-plane model with four layers:

1. **Observation layer**
   - platform modules remain backed by `/api/platform/*`
   - each module keeps kubectl-backed, repo-rooted read paths
   - modules expose operator-readable summaries instead of raw JSON dumps

2. **Aggregation layer**
   - a `GlobalHealth` component aggregates live module status across:
     - database
     - cache
     - storage
     - edge
     - observability
   - the home page becomes a structured control surface rather than a linear debug page

3. **Guidance layer**
   - an `OperatorInsights` component translates warn/error states into operator guidance
   - the console explicitly supports the flow:
     - observe
     - understand
     - decide

4. **Governed execution layer**
   - platform actions are exposed through dashboard API routes, not direct browser-side shell execution
   - restart actions are guarded by:
     - read-only mode checks
     - execution guards
     - audit logging
     - optional dry-run behavior
   - execution flow becomes:
     - UI intent
     - policy/guard validation
     - API execution
     - audit trace

## Consequences

### Positive
- the dashboard becomes a real operator interface instead of a passive infra dump
- federated platform modules share a common UX grammar
- platform status is readable globally and locally
- guided action is possible without abandoning repo-first governance
- restart operations are safer thanks to read-only checks, execution guardrails and audit logging
- the platform is closer to a product-grade control plane

### Negative
- the dashboard now owns more operator semantics and must stay aligned with infra truth
- action APIs introduce higher responsibility for policy enforcement and auditability
- future platform actions must follow the same guarded execution pattern to avoid drift

## Invariants
The following invariants remain mandatory:
- repo-first only
- no direct live-cluster patch workflow from the dashboard UI
- no runtime drift
- no bypass of read-only mode
- no bypass of RBAC / platform policy checks
- no module-specific UX that regresses into raw debug JSON as the primary operator experience

## Implementation notes
The decision is realized through:
- shared federated module card components
- hardened module UIs for database, cache, storage, edge and observability
- `GlobalHealth` live aggregation
- `OperatorInsights` guidance
- governed restart action route
- execution guard helper
- audit log helper

## Follow-up
Subsequent ADRs or patches may extend this model with:
- richer action policies
- audit UI exposure
- rollback / scaling / rollout controls
- logs and events correlation
- higher-level operator automation
