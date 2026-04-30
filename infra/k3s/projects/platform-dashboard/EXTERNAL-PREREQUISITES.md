# platform-dashboard — external prerequisites

This project is the K3s-side scaffold for the platform administration console.

## Current status

This project deploys three workloads:

- paas-dashboard: Next.js dashboard web/BFF
- paas-control-plane: HTTP control-plane API
- paas-control-plane-operations-worker: asynchronous operation worker

Current execution model:

    Dashboard UI
      -> dashboard API routes
      -> control-plane HTTP API
      -> control-plane runtime/adapters
      -> Kubernetes API / platform scripts

The dashboard web pod does not mount /platform and does not execute local PaaS scripts. It communicates with the control-plane through PAAS_CONTROL_PLANE_URL.

The /platform runtime payload is used by:

- paas-control-plane
- paas-control-plane-operations-worker

## Provided by this project

- namespace
- quotas and limits
- network policies
- dashboard deployment/service/ingress
- control-plane deployment/service
- operations-worker deployment
- ServiceAccount
- reader and deployer ClusterRoles in the base kustomization
- runtime ConfigMaps for the control-plane and worker
- separate ConfigMaps for dashboard web and control-plane runtime configuration

## Required before live enablement

### 1. Images

The following images must exist and be pullable:

- ghcr.io/lamallamadel/paas-dashboard:dev
- ghcr.io/lamallamadel/paas-control-plane:dev

If the cluster cannot pull from GHCR anonymously, provide:

- ghcr-pull-secret

### 2. Dashboard web configuration

The dashboard web pod consumes:

- paas-dashboard-config
- paas-dashboard-auth-secret

The dashboard web configuration must stay limited to web/auth/control-plane client settings:

- NODE_ENV
- PORT
- AUTH_MODE
- PAAS_CONTROL_PLANE_URL
- CONTROL_PLANE_TIMEOUT_MS
- NEXTAUTH_URL

The dashboard web pod must not depend on:

- PAAS_REPO_ROOT
- PAAS_SCRIPT_PATH
- PAAS_CONTRACTS_DIR
- PAAS_KUBECONFIG_PATH
- /platform
- local script execution

### 3. Control-plane runtime configuration

The control-plane and operations-worker consume:

- paas-control-plane-config
- paas-dashboard-auth-secret

The control-plane runtime config owns the legacy/runtime execution paths:

- PAAS_K8S_AUTH_MODE=incluster
- PAAS_REPO_ROOT=/platform
- PAAS_SCRIPT_PATH=/platform/infra/scripts/paas/paas.sh
- PAAS_CONTRACTS_DIR=/platform/infra/platform-contract/examples
- PAAS_KUBECONFIG_PATH=/platform/.kube/incluster-kubeconfig
- PAAS_AUDIT_DIR=/platform/.paas/audit
- PAAS_OPERATIONS_DIR=/operations

The runtime payload is projected from infra/k3s/projects/platform-dashboard/runtime/ through generated ConfigMaps and copied into /platform by the control-plane/worker init containers.

To refresh the mirrored runtime payload from repo sources:

    bash infra/k3s/projects/platform-dashboard/sync-runtime-assets.sh

### 4. Cluster authentication strategy

The scaffold targets in-cluster Kubernetes authentication through:

- ServiceAccount
- reader ClusterRole
- deployer ClusterRole
- generated kubeconfig written to PAAS_KUBECONFIG_PATH for the control-plane runtime

The dashboard web pod does not need a local kubeconfig.

### 5. RBAC posture

RBAC is included in the base kustomization:

- reader RBAC: observation/read access
- deployer RBAC: write/deploy/operator actions

The dashboard applies application-level permissions before calling the control-plane. Kubernetes RBAC remains the final infra authorization layer.

### 6. Auth secrets

The manifest scaffold expects a Kubernetes secret named:

- paas-dashboard-auth-secret

Required keys:

- KEYCLOAK_ISSUER
- KEYCLOAK_CLIENT_ID
- KEYCLOAK_CLIENT_SECRET
- NEXTAUTH_SECRET

Important:

- placeholder values must be replaced before real deployment;
- real values must come from an external secret authority or sync process;
- no production or dev-real secret values should be committed to git;
- if AUTH_MODE=required, missing auth keys make the deployment invalid.

### 7. Validation behavior

If auth is enabled, ingress behavior may redirect / to /login.

Expected checks:

- /api/health reports dashboard web health
- root page exposes the dashboard UI or redirects according to auth policy
- write actions work only when dashboard permissions and Kubernetes RBAC allow them

### 8. Project Keycloak bootstrap/apply

For project-scoped Keycloak provisioning, the canonical operator flow remains:

    bash infra/scripts/paas/paas.sh project keycloak-bootstrap <project.yaml> [catalog.dev.yaml]
    bash infra/scripts/paas/paas.sh project keycloak-apply <project.yaml> [catalog.dev.yaml] [kubeconfig-path]

This flow belongs to the platform/control-plane/operator runtime, not to direct dashboard web execution.
