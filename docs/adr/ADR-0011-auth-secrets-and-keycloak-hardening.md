# ADR-0011: Hardening auth, secrets invariants, and Keycloak lifecycle

- Status: Accepted, partially implemented (the sync checks the invariants, but shows no summary of the changes)
- Date: 2026-03-22
- Deciders: Platform / PaaS
- Technical Story: Stabilize auth and secrets behavior after runtime drift observed on Keycloak/Postgres integration

## Context

The platform has a sound overall architecture, but runtime incidents exposed a structural gap between doctrine, secret authority, and operational invariants.

The concrete failure observed was:
- Keycloak deployment failed to connect to PostgreSQL because `auth-secret.KC_DB_PASSWORD` diverged from the password actually used by PostgreSQL.
- Keycloak also depends on bootstrap admin semantics that are only valid on first database initialization.
- The realm provisioning job is correct in principle, but its reliability depends on a stable and deterministic auth/bootstrap lifecycle.
- The dashboard security posture is currently too permissive when OIDC settings are absent, because auth behavior is partially inferred from environment presence instead of a strict declared mode.

These are not isolated bugs. They reveal missing platform invariants.

## Decision

The platform will be hardened around four mandatory changes:

1. **Secrets invariants will become explicit and enforced**
2. **Dashboard auth will become fail-closed when auth is required**
3. **Keycloak lifecycle will be documented and stabilized as an operational model**
4. **Secrets synchronization will be governed by validation rules rather than blind propagation**

The packaging/export topic is intentionally out of scope for this ADR.

---

## 1. Enforce secrets invariants

### Problem

The current model allows divergence between:
- `postgres-secret.POSTGRES_USER`
- `postgres-secret.POSTGRES_PASSWORD`
- `auth-secret.KC_DB_USERNAME`
- `auth-secret.KC_DB_PASSWORD`

When Keycloak uses the shared platform PostgreSQL instance, these values must be coherent.

### Decision

When `auth` uses the shared platform PostgreSQL service:
- `KC_DB_USERNAME` must match `POSTGRES_USER`
- `KC_DB_PASSWORD` must match `POSTGRES_PASSWORD`

This relationship is now a platform invariant, not a convention.

### Consequences

The platform must implement one of these patterns:
- a single secret source reused by both mappings, or
- distinct variables with a blocking validation step that enforces equality when `KC_DB_HOST=postgres`

### Expected outcome

A redeploy or secret sync must no longer be able to recreate:
- `password authentication failed for user "app"`

---

## 2. Make dashboard auth fail-closed

### Problem

The dashboard currently allows a permissive fallback when OIDC settings are absent. This is acceptable for ad hoc local experiments, but not as the default platform posture.

### Decision

`AUTH_MODE` becomes the explicit authority for dashboard auth behavior.

Supported modes must be explicit:
- `required`
- `disabled`

Rules:
- if `AUTH_MODE=required`, the application must fail to start unless all required OIDC and NextAuth variables are present
- if `AUTH_MODE=disabled`, the no-auth posture must be deliberate and visible
- missing auth variables must never silently imply access without auth

### Expected outcome

Security posture becomes deterministic and reviewable.

---

## 3. Stabilize the Keycloak lifecycle

### Problem

The current auth flow mixes several lifecycle phases:
- Keycloak bootstrap admin creation
- persistent DB state
- realm provisioning via job

This caused confusion because `KEYCLOAK_ADMIN` / `KEYCLOAK_ADMIN_PASSWORD` only apply on first bootstrap of a fresh Keycloak database.

### Decision

The platform will formally distinguish three separate operational modes:

1. **Fresh bootstrap**
   - empty DB
   - admin user initialized from bootstrap env
   - realm provisioning job creates or updates realm state

2. **Steady-state restart**
   - existing DB
   - bootstrap admin env is no longer the source of truth
   - runtime relies on persisted Keycloak state

3. **Reset / recovery path**
   - explicit dev-only reset process
   - documented sequence to recreate DB-backed auth state deterministically

### Operational rule

Realm provisioning remains repo-first and idempotent, but it must be documented as dependent on a valid and reachable Keycloak admin state.

### Expected outcome

The successful creation of realm `paas` becomes a normal, repeatable outcome rather than a fragile runtime coincidence.

---

## 4. Govern secrets synchronization

### Problem

The current sync model appears to propagate mapped values from Infisical into Kubernetes secrets, but without validating semantic relationships between keys.

This is insufficient for platform-critical secrets.

### Decision

The sync mechanism must evolve from blind synchronization to governed synchronization.

### Required controls

Before writing Kubernetes secrets, the sync layer must support:
- invariant checks
- a validation-only mode
- a readable diff or summary of intended changes
- clear traceability from Infisical keys to Kubernetes secret keys

### Minimum required invariant for this scope

If Keycloak uses the shared PostgreSQL service, then:
- `PLATFORM_AUTH_KC_DB_USERNAME == PLATFORM_POSTGRES_USER`
- `PLATFORM_AUTH_KC_DB_PASSWORD == PLATFORM_POSTGRES_PASSWORD`

or the sync must fail.

### Expected outcome

Secret authority remains Infisical, but policy enforcement becomes part of the sync path.

---

## 5. Align documentation with runtime reality

### Problem

Some operational documents still normalize separate DB passwords for PostgreSQL and Keycloak, which contradicts the actual runtime dependency in this platform design.

### Decision

Auth and secrets documentation must be updated to reflect:
- the real Keycloak bootstrap semantics
- the shared DB credential invariant
- the difference between bootstrap values and persisted state
- the correct dev reset procedure

### Expected outcome

Operators should no longer need implicit memory of prior failures to understand the correct platform behavior.

---

## Consequences

### Positive

- Fewer auth regressions after sync or redeploy
- Deterministic dashboard security posture
- Clearer Keycloak operational model
- Stronger coherence between doctrine and runtime

### Negative

- Slightly stricter secret management process
- More validation logic in sync tooling
- Explicit handling required for local no-auth development modes

---

## Non-goals

This ADR does not cover:
- repository archive/package hygiene
- dashboard feature expansion
- non-auth platform components beyond their dependency on shared secrets/auth

---

## Implementation order

1. Audit and harden the secret synchronization script
2. Enforce the PostgreSQL/Keycloak DB credential invariant
3. Update auth/secrets documentation
4. Make dashboard auth fail-closed under `AUTH_MODE=required`
5. Add post-deploy auth verification for the `paas` realm

---

## Done criteria

This ADR is considered implemented when:

- a secret sync can no longer introduce a Keycloak/PostgreSQL credential mismatch
- a full auth redeploy succeeds deterministically on fresh state
- the dashboard fails closed when auth is required and OIDC config is missing
- documentation accurately describes the runtime lifecycle and invariants


## Alignment decision

Current enforced direction:

- dashboard auth mode target is `AUTH_MODE=required`
- auth configuration must be explicit and fail-closed
- required dashboard auth inputs are:
  - `KEYCLOAK_ISSUER`
  - `KEYCLOAK_CLIENT_ID`
  - `KEYCLOAK_CLIENT_SECRET`
  - `NEXTAUTH_SECRET`
- repository manifests may contain placeholders only
- placeholder-only secret manifests are scaffolding, not proof of deployable auth readiness
- no fallback doctrine should describe missing auth inputs as an accepted no-auth runtime for the in-cluster dashboard target
