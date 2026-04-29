# platform-dashboard — external prerequisites

This project is the K3s-side scaffold for the dashboard workload.

## Current status

This project deploys the dashboard workload in **operator-capable mode** with control-plane and operations-worker sidecar deployments, aligned with the repository project template.

It provides:

- namespace
- quotas and limits
- network policies
- deployment/service/ingress (dashboard, control-plane, operations-worker)
- ServiceAccount and tiered cluster RBAC (reader base + deployer overlay)

Write/admin flows are enabled through the `overlays/operator/` kustomize overlay which adds deployer-level RBAC.

## Required before live enablement

### 1. Dashboard image

The dashboard image must exist and be pullable:

- `ghcr.io/lamallamadel/paas-dashboard:dev`

Expected build/publish workflow:

- `.github/workflows/dashboard-image.yml`

If the cluster cannot pull from GHCR anonymously, provide an image pull secret and wire it into the deployment.

Expected secret name:

- `ghcr-pull-secret`

### 2. Runtime access to the platform repo

The current dashboard code expects:

- `infra/scripts/paas/paas.sh`
- `infra/platform-contract/examples`
- a repo root one level above the running app

The current scaffold configmap also assumes these runtime paths inside the pod:

- `PAAS_K8S_AUTH_MODE=incluster`
- `PAAS_REPO_ROOT=/platform`
- `PAAS_SCRIPT_PATH=/platform/infra/scripts/paas/paas.sh`
- `PAAS_CONTRACTS_DIR=/platform/infra/platform-contract/examples`
- `PAAS_AUDIT_DIR=/platform/.paas/audit`

The current scaffold now addresses this by:

- projecting the required PaaS/platform scripts and example contracts from `infra/k3s/projects/platform-dashboard/runtime/` through generated ConfigMaps;
- copying that runtime payload into `/platform` through an init container;
- preparing writable paths for audit and generated kubeconfig content;
- starting the dashboard through `dashboard/scripts/start-dashboard.sh`.

This removes the previous hard dependency on outbound git access from the pod for observer mode.

To refresh the mirrored runtime payload from the repo sources, use:

    bash infra/k3s/projects/platform-dashboard/sync-runtime-assets.sh

The mirrored runtime payload is also the contract used by the dashboard for the project Keycloak realm flow exposed through:

- `bash infra/scripts/paas/paas.sh project keycloak-bootstrap <project.yaml> [catalog.dev.yaml]`
- `bash infra/scripts/paas/paas.sh project keycloak-apply <project.yaml> [catalog.dev.yaml] [kubeconfig-path]`

### 3. Cluster authentication strategy

The scaffold now targets **in-cluster authentication first** through:

- `ServiceAccount`
- reader `ClusterRole` + deployer `ClusterRole` in the base kustomization
- `PAAS_K8S_AUTH_MODE=incluster`
- generated kubeconfig written to `PAAS_KUBECONFIG_PATH`

A mounted kubeconfig remains a fallback option, but it is no longer the primary target for the `platform-dashboard` scaffold.

### 4. Auth secrets

The manifest scaffold now expects a Kubernetes secret named:

- `paas-dashboard-auth-secret`

Current repo scaffold:

- `infra/k3s/projects/platform-dashboard/secret.yaml`

Required keys:

- `KEYCLOAK_ISSUER`
- `KEYCLOAK_CLIENT_ID`
- `KEYCLOAK_CLIENT_SECRET`
- `NEXTAUTH_SECRET`

Important:

- `secret.yaml` is a template scaffold only;
- placeholder values must be replaced before any real deployment;
- this secret is consumed by the main `paas-dashboard` container through `envFrom.secretRef`;
- `KEYCLOAK_ISSUER` must be the exact realm issuer exposed by the federated auth service;
- the target OIDC client name is `paas-dashboard`;
- the expected callback route stays `/api/auth/callback/keycloak`;
- the public dashboard login entry stays `/login`;
- the dev/public Keycloak issuer target is `http://auth.dev.local/realms/paas`;
- the dev/public dashboard host target is `http://dashboard.dev.local`;
- the corresponding OIDC redirect must therefore include `http://dashboard.dev.local/api/auth/callback/keycloak`.

Recommended target naming:

- realm: `paas`
- client: `paas-dashboard`
- roles:
  - `platform-admin`
  - `operator`
  - `auditor`
  - `viewer`

Repo-first contract only:

- define the realm/client/roles contract in repo docs first;
- provision the actual Keycloak objects through the platform auth workflow later;
- do not treat this scaffold as proof that live Keycloak provisioning is already automated.

If these keys are absent while `AUTH_MODE=required`, the dashboard must be treated as misconfigured and must not be considered a valid runnable deployment.

### 5. Validation behavior

If auth is enabled, ingress behavior may redirect to `/login` instead of returning plain `200` on `/`.

Plan a dedicated dashboard smoke check rather than relying only on the generic project ingress smoke.

The dedicated smoke now expects:

- `/api/health` to report service health only
- the root page to expose the dashboard UI
- write actions (create/deploy/restart) to be functional when deployer RBAC is bound

### 6. Write/admin flows

Write flows are now covered by the deployer RBAC included in the base kustomization. For production hardening:

- review repo write strategy before enabling in non-dev environments,
- deployer RBAC is separated into `overlays/operator/` — omit the overlay for observer deployments,
- audit logs are written to `PAAS_AUDIT_DIR` and operations are persisted in the Postgres-backed operation store.


### `paas-dashboard-auth-secret`
Usage:
- injection de `KEYCLOAK_ISSUER`, `KEYCLOAK_CLIENT_ID`, `KEYCLOAK_CLIENT_SECRET`, `NEXTAUTH_SECRET`
- `NEXTAUTH_URL` selon politique d'environnement

Observation:
- ce secret ne doit plus être versionné comme source de vérité dans le kustomize de base
- le dashboard ne doit pas démarrer avec des placeholders appliqués

Conséquence:
- le namespace `platform-dashboard` doit être préparé avec ce `Secret` avant application du deployment `paas-dashboard`

## Required external secrets

The dashboard auth secret manifest in this repo is scaffold-only.

Before deploying with `AUTH_MODE=required`, provide real values externally for:
- `KEYCLOAK_ISSUER`
- `KEYCLOAK_CLIENT_ID`
- `KEYCLOAK_CLIENT_SECRET`
- `NEXTAUTH_SECRET`

Accepted posture:
- repo contains placeholders only
- real values are injected by external secret authority / sync process
- no production or dev-real secret values are committed to git
- placeholder-only secrets must not be treated as a deployable live configuration

## Project Keycloak bootstrap/apply

For project-scoped Keycloak provisioning, the canonical operator flow is now:

```bash
bash infra/scripts/paas/paas.sh project keycloak-bootstrap <project.yaml> [catalog.dev.yaml]
bash infra/scripts/paas/paas.sh project keycloak-apply <project.yaml> [catalog.dev.yaml] [kubeconfig-path]
```

Expected sequence:

1. declare the Keycloak contract in the project yaml;
2. bootstrap the dev secret catalog material;
3. apply the rendered project realm bundle to the shared auth namespace;
4. refresh dashboard runtime assets when repo runtime scripts change.

This keeps the dashboard/runtime documentation aligned with the actual PaaS Keycloak project flow already implemented in the repo.
