# ADR-0008 — Auth hostname contract reconciliation and Infisical secret authority

## Status
Accepted

## Context

The platform is operated through contracts and reconciled deployment flows, not through live tactical patching.

A production issue on dashboard authentication exposed a contract drift across the auth surface:

- the dashboard runtime is exposed on a `*.dev.local` operator hostname
- the live secret delivered to the dashboard contains a Keycloak issuer on `auth.paas.local`
- the dashboard fails authentication with DNS resolution failure on that issuer
- login failure is therefore not caused by the login button itself, but by configuration authority drift

The issue is not an application-only bug. It is a control-plane configuration problem involving:

- hostname canon
- auth redirect/origin contract
- secret authority
- delivery of runtime configuration into Kubernetes

The project also uses **Infisical** for secrets management. Therefore, Kubernetes secrets for authentication must not become an independent mutable source of truth.

## Decision

We formalize the following rules.

### 1. Hostname canon is contract-driven and unique
A single canonical hostname family must be used for the operator auth surface.

For a given environment, the following must be aligned with the same canonical family:

- dashboard public URL
- Keycloak public issuer URL
- Keycloak redirect URIs
- Keycloak web origins
- post-logout redirect URIs
- dashboard runtime auth variables

No mixed naming such as `*.dev.local` in one place and `*.paas.local` in another is allowed for the same environment.

### 2. Infisical is the secret authority
Authentication secrets are owned by Infisical.

Kubernetes secrets are delivery artifacts only.

The following values must be sourced from Infisical and must reflect the canonical auth contract:

- `KEYCLOAK_ISSUER`
- `KEYCLOAK_CLIENT_ID`
- `KEYCLOAK_CLIENT_SECRET`
- `NEXTAUTH_SECRET`
- `NEXTAUTH_URL` if managed as secret/config by environment policy

It is forbidden to treat a live Kubernetes secret as the authoritative place to fix auth drift.

### 3. Contracts must be mutually consistent
The following artifacts must be aligned before deployment:

- ADRs and auth documentation
- Keycloak realm/client contract
- ingress hostnames
- dashboard runtime config
- secret definitions delivered from Infisical

If one of these differs from the others, the environment is considered contract-invalid even if individual components are syntactically correct.

### 4. Deployment follows reconciliation, not live patching
Authentication fixes must be applied through the normal contract and secret reconciliation flow:

- update canonical contract
- update Infisical values
- update Keycloak client/realm configuration if required
- redeploy / reconcile platform manifests
- verify runtime matches declared contract

Direct live patching of auth settings in Kubernetes is not the operating model.

## Consequences

### Positive
- auth failures are diagnosed at the right level: contract and secret authority
- hostname and identity surfaces become predictable
- Infisical retains its correct role as secret source of truth
- runtime auth configuration becomes auditable and reproducible
- dashboard login UX can evolve on top of a stable auth substrate

### Negative
- seemingly small auth issues may require multi-artifact reconciliation
- deployment validation must include hostname/auth consistency checks
- teams must resist tactical live fixes when under time pressure

## Invariants

The following invariants are mandatory:

- contracts first
- one canonical hostname family per environment
- Infisical is source of truth for auth secrets
- Kubernetes secrets are delivery artifacts only
- no mixed auth hostname conventions inside the same environment
- no production auth repair by manual live secret patching as the standard method

## Required alignment set

For each environment, the following values must resolve to one coherent contract set:

- dashboard URL
- Keycloak issuer
- callback URL
- logout redirect URL
- web origins
- secret-delivered issuer/client settings

## Follow-up

The platform must now complete:

1. canonical environment hostname decision
2. realm/client redirect and origin reconciliation
3. Infisical secret reconciliation with the chosen canon
4. deployment/runtime verification against the contract
5. only after auth substrate is stable, login UX enhancement work

