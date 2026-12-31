# ADR-0012: Zero-deployment contract for shared auth and dashboard OIDC

- Status: Accepted. The `dev.local` addresses below are those of dev: each environment sets its own (ADR-0014)
- Date: 2026-03-22
- Deciders: Platform / PaaS
- Technical Story: Make auth + dashboard bootstrap deterministic from repo, secret authority, and cluster manifests only

## Context

The platform must be able to converge from a zero or reset state without manual repair operations.

The target scope of this ADR is the shared auth and dashboard access path:

- PostgreSQL shared database
- Keycloak
- realm `paas`
- OIDC client `paas-dashboard`
- protected dashboard login flow

Recent runtime failures showed that a working cluster was possible, but not yet guaranteed from a fresh deployment without operator memory. Problems included:

- Keycloak database credentials diverging from PostgreSQL credentials
- Keycloak bootstrap admin semantics being misunderstood after first initialization
- realm provisioning depending on a valid admin state
- dashboard auth remaining structurally incomplete for a true bootstrap-safe OIDC flow

The platform needs a formal zero-deployment contract.

## Decision

A zero-deployment of shared auth and dashboard is considered valid only if the system can reconstruct itself from:

- repository manifests and contracts
- external secret authority
- Kubernetes deployment and provisioning jobs

without relying on:

- manual UI changes in Keycloak
- ad hoc runtime patches
- `kubectl exec`
- operator memory of hidden invariants

This ADR defines the mandatory preconditions, invariants, order of convergence, and validation criteria.

---

## 1. Scope

This ADR covers only:

- `platform-shared/postgres`
- `platform-shared/auth`
- `infra/platform-auth/keycloak/realm-paas.json`
- `platform-dashboard`
- the OIDC integration path between Keycloak and dashboard

This ADR does not cover:

- archive/package hygiene
- non-auth project workloads
- write/admin dashboard flows beyond auth access

---

## 2. Secret authority

### Decision

Infisical is the only secret authority.

Kubernetes secrets are runtime projections only.

No manual mutation of Kubernetes secrets is considered part of the normal operating model.

### Consequence

A zero deployment is valid only if all required runtime secrets can be recreated from the external secret authority and the catalog/sync mechanism.

---

## 3. Required secrets

### platform-shared / postgres-secret

Required keys:

- `POSTGRES_DB`
- `POSTGRES_USER`
- `POSTGRES_PASSWORD`

### platform-shared / auth-secret

Required keys:

- `KEYCLOAK_ADMIN`
- `KEYCLOAK_ADMIN_PASSWORD`
- `KC_DB_USERNAME`
- `KC_DB_PASSWORD`

### platform-dashboard / paas-dashboard-auth-secret

Required keys:

- `KEYCLOAK_ISSUER`
- `KEYCLOAK_CLIENT_ID`
- `KEYCLOAK_CLIENT_SECRET`
- `NEXTAUTH_SECRET`

Additional keys may be required by the retained runtime strategy:

- `NEXTAUTH_URL`
- `NEXTAUTH_URL_INTERNAL`

---

## 4. Mandatory invariants

### 4.1 Shared database invariant

If Keycloak uses the shared PostgreSQL service, then:

- `KC_DB_USERNAME == POSTGRES_USER`
- `KC_DB_PASSWORD == POSTGRES_PASSWORD`

This is not a convention. It is a mandatory platform invariant.

A secret sync must fail if this invariant is violated.

### 4.2 Public issuer invariant

The canonical public issuer for the platform realm is:

- `http://auth.dev.local/realms/paas`

The dashboard must consume exactly this value as:

- `KEYCLOAK_ISSUER`

### 4.3 Dashboard client invariant

The Keycloak client `paas-dashboard` must contain at minimum:

- redirect URI  
  `http://dashboard.dev.local/api/auth/callback/keycloak`
- web origin  
  `http://dashboard.dev.local`

### 4.4 Dashboard auth mode invariant

A standard protected zero deployment must not implicitly degrade into no-auth mode.

For the protected deployment contract:

- `AUTH_MODE=required`

Any optional or disabled auth mode must be explicit and treated as a non-default operating mode.

---

## 5. Order of convergence

### Phase A — Secret convergence

1. Secret values exist in Infisical.
2. Catalog mappings are valid.
3. Secret invariants are validated before sync.
4. Kubernetes secrets are created or updated from the validated source.

### Phase B — Database and Keycloak bootstrap

1. PostgreSQL starts successfully.
2. Keycloak starts successfully and reaches PostgreSQL.
3. On first bootstrap of an empty Keycloak DB, `KEYCLOAK_ADMIN` and `KEYCLOAK_ADMIN_PASSWORD` create the bootstrap admin.
4. On restart with persisted DB state, bootstrap admin env values are no longer treated as the operational truth.

### Phase C — Realm provisioning

1. The Keycloak admin endpoint is reachable.
2. The provisioning job authenticates successfully.
3. The realm `paas` is created or updated from the repo contract.

### Phase D — Dashboard OIDC convergence

1. The Keycloak realm exists.
2. The `paas-dashboard` client exists.
3. The dashboard secret contains the required OIDC values.
4. The dashboard starts with auth configuration complete.

### Phase E — Functional validation

1. The realm OIDC discovery endpoint responds.
2. The dashboard auth providers endpoint exposes Keycloak.
3. Unauthenticated access to `/` is redirected.
4. The login flow redirects to Keycloak.
5. The callback route creates a valid session.
6. The authenticated user reaches the dashboard.

---

## 6. Repo-owned truth

The repository must remain the source of truth for:

- Keycloak deployment contract
- realm provisioning job
- `realm-paas.json`
- dashboard deployment manifests
- dashboard OIDC contract documentation
- secret catalog
- secret sync scripts
- invariant validators
- operating documentation and ADRs

The repository must not assume that manual state created in Keycloak UI is part of the valid baseline.

---

## 7. Allowed external dependencies

The following may remain external to the repository, but must be explicitly contracted:

- Infisical secret values
- GHCR image availability
- image pull credentials
- host resolution for `auth.dev.local` and `dashboard.dev.local`

These are valid prerequisites, but they must not replace the repository contract.

---

## 8. Zero-deployment success criteria

A zero deployment is considered conformant only if all of the following are true.

### Auth success criteria

- Keycloak starts without crash
- Keycloak reaches PostgreSQL successfully
- the realm `paas` exists
- the OIDC issuer is correct

### Secret success criteria

- no divergence exists between PostgreSQL and Keycloak DB credentials
- a sync cannot complete if the shared DB invariant is broken

### Dashboard success criteria

- the Keycloak provider is exposed by NextAuth
- unauthenticated access to `/` is redirected
- the login action triggers the OIDC flow
- the callback succeeds
- the authenticated session is established

### Operating model success criteria

- no manual patching of runtime state is required
- no manual UI changes in Keycloak are required
- no `kubectl exec` is required
- no implicit operator memory is required

---

## 9. Non-conformance conditions

The zero-deployment contract is violated if any of the following occurs:

- Keycloak fails to start due to DB credential mismatch
- the realm is not provisioned automatically
- the dashboard starts with an incomplete OIDC contract
- the dashboard silently falls back to no-auth in a protected deployment
- the dashboard login action does not redirect into the OIDC flow
- an operator must manually repair state in Keycloak UI or in Kubernetes secrets

---

## 10. Current status

### Already improved

- shared DB secret invariant is now validated before sync
- auth and realm provisioning runtime path is operational
- realm `paas` exists
- `paas-dashboard` client exists
- dashboard OIDC secret path is structurally in place

### Not yet fully closed

- protected dashboard mode is not yet fully formalized as fail-closed
- the full dashboard login redirect flow still requires final validation as part of the zero-deployment contract
- the lifecycle of the dashboard client secret is not yet fully standardized in the repository workflow
- the end-to-end bootstrap acceptance procedure is not yet fully codified

---

## 11. Required follow-up work

1. Keep secret invariant validation mandatory before sync
2. Enforce protected dashboard auth mode explicitly
3. Finalize the dashboard OIDC bootstrap contract
4. Add a post-deploy acceptance checklist for zero deployment
5. Ensure documentation matches the real runtime model

---

## 12. Done criteria

This ADR is implemented when:

- a fresh deployment can recreate PostgreSQL, Keycloak, realm `paas`, and dashboard auth without manual fixes
- secret sync fails on invalid shared DB credential mappings
- dashboard protected mode is explicit and fail-closed
- the login flow redirects to Keycloak and returns with a valid session
- repository docs describe the actual zero-deployment operating model


## Required auth contract

For the dashboard contract to be considered auth-ready, all of the following must be supplied through external secret authority or equivalent runtime provisioning:

- `KEYCLOAK_ISSUER`
- `KEYCLOAK_CLIENT_ID`
- `KEYCLOAK_CLIENT_SECRET`
- `NEXTAUTH_SECRET`

Repository secret manifests are scaffold-only when they contain placeholders.
A placeholder-only manifest does not satisfy zero-deployment readiness by itself.
