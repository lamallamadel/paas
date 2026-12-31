# ADR-0007 — Federated operator control plane, governed actions, and authentication alignment

## Status
Accepted, partially implemented. Actions are governed and logged, but the audit log only lives in Loki,
which keeps 7 days on staging.

## Context

The Federal Console has evolved from a read-only dashboard into an operator-oriented control plane with:

- federated platform modules backed by `/api/platform/*`
- a structured home surface (not a debug page)
- global health aggregation
- operator guidance (insights)
- governed execution (restart via API)
- execution guards, audit logging, and dry-run support

At the same time, a UI/UX reference (design mockup with login flows) introduces:

- richer visual hierarchy (sidebar, contextual header, operator identity)
- advanced authentication UX (multi-step login, MFA, risk awareness)
- broader functional promises (OIDC, passkeys, wallet, zero-trust signals)

However, the mockup is not technically authoritative:
- authentication is simulated client-side (cookie-based)
- no server-side validation or token verification
- no real RBAC enforcement
- several features are present as UX promises, not implemented capabilities

The platform must evolve **without breaking existing invariants**:

- repo-first only
- no live cluster mutation outside governed APIs
- no runtime drift
- Model C preserved (federation through dashboard)
- identity and RBAC aligned with ADR-0003 and ADR-0004
- console UX aligned with ADR-0005
- operator interfaces exposed via ADR-0006

## Decision

We formalize the Federal Console as a **federated operator control plane** with strict separation between:

### 1. Operator UX (presentation layer)
- may take inspiration from advanced mockups:
  - sidebar navigation
  - contextual headers (env, mode, identity)
  - multi-step login UX
  - MFA / risk messaging
- may expose future capabilities visually
- must clearly distinguish:
  - implemented features
  - planned / simulated features

### 2. Platform truth (execution and data layer)
- all platform state must come from:
  - repo
  - kubectl-backed API routes
- no client-side simulation of platform truth
- no direct browser-side execution

### 3. Authentication (non-negotiable boundary)
- real authentication is enforced via:
  - Keycloak (identity provider)
  - NextAuth / Auth.js (session integration)
- forbidden patterns:
  - cookie-only authentication flags
  - client-side-only login validation
  - bypass of server session checks
- UI login flows may be richer, but must resolve to:
  - a real authenticated session
  - validated tokens
  - RBAC-compatible identity

### 4. Control plane layers (confirmed model)

The system is explicitly structured into:

#### Observation layer
- federated modules (database, cache, storage, edge, observability)
- kubectl-backed APIs
- operator-readable summaries (no raw JSON as primary UX)

#### Aggregation layer
- `GlobalHealth`
- cross-module status synthesis

#### Guidance layer
- `OperatorInsights`
- translation of signals into operator meaning

#### Execution layer
- governed API routes (`/api/platform/actions/*`)
- no direct kubectl from UI

#### Safety layer
- read-only mode enforcement
- execution guards (`execution-guard.ts`)
- audit logging (`audit-log.ts`)
- optional dry-run support

Execution flow is:

UI intent → policy/guard → API → kubectl → audit

## Consequences

### Positive
- the dashboard becomes a real operator control plane
- UI/UX can evolve without compromising system truth
- authentication is anchored in a secure, federated identity model
- actions are traceable, guarded, and auditable
- the system is product-ready (not just technical)

### Negative
- stricter separation requires discipline between UX and backend
- mockup features cannot be blindly implemented
- authentication complexity increases (Keycloak + session + RBAC alignment)
- all future actions must follow the governed execution pattern

## Invariants

The following rules are mandatory:

- repo-first only
- no runtime drift
- no direct cluster mutation from UI
- no bypass of read-only mode
- no bypass of RBAC / policy checks
- no client-side-only authentication
- no use of simulated login as a real access mechanism
- no regression to raw JSON as primary operator UX

## Implementation notes

Implemented elements:

- federated module cards (shared UI pattern)
- hardened modules (database, cache, storage, edge, observability)
- structured home control surface
- `GlobalHealth` live aggregation
- `OperatorInsights` guidance
- restart action API
- execution guard
- audit log
- dry-run mode

UX inspiration (non-authoritative):

- sidebar navigation
- contextual operator identity display
- multi-step login UX
- MFA / risk communication

Authentication baseline:

- Keycloak realm contract (repo-first)
- NextAuth session integration
- RBAC enforcement in UI and APIs

## Follow-up

Next steps may include:

- audit log UI exposure
- logs / events inspection
- scaling / rollback actions
- richer policy engine
- step-up authentication (real, not simulated)
- operator automation and remediation flows

