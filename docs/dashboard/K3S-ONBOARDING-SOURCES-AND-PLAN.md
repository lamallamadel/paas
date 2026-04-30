# Dashboard K3s onboarding — sources and implementation plan

## Why this document exists

This document is the repository-local source of truth for introducing the dashboard as a real K3s project under `infra/k3s/projects/`.

It exists to answer two practical questions:

1. where the actual sources already live in the repo;
2. what must be created under `infra/k3s/projects/platform-dashboard/` to make the dashboard a first-class project in the platform inventory and CI checks.

## Current sources of truth

### Dashboard application source

- App code: `dashboard/`
- Runtime container build: `dashboard/Dockerfile`
- Current app contract: `dashboard/app-contract.yaml`

These files are the functional source for the dashboard workload itself.

### K3s project structure rules

- Template: `infra/k3s/projects/_template/README.md`
- Inventory and governance: `infra/k3s/projects/README.md`
- Structural validation: `infra/scripts/ci/check-projects-structure.py`
- Kustomize validation: `infra/scripts/ci/check-kustomize-builds.sh`
- Apply flow: `infra/scripts/deploy/apply-project.sh`
- Validation flow: `infra/scripts/deploy/validate-project.sh`

These files define what counts as a real tracked K3s project in this repository.

### Existing platform references

Use these as reference implementations:

- `infra/k3s/projects/project-pilot/`
- `infra/k3s/projects/platform-shared/`
- `infra/k3s/projects/platform-observability/`

### Dashboard runtime dependencies already encoded in the app

The dashboard currently assumes:

- a configurable repo root available on disk;
- `infra/scripts/paas/paas.sh` available on disk;
- contracts under `infra/platform-contract/examples`;
- either a kubeconfig path or default/in-cluster Kubernetes auth.

This is currently implemented in:

- `dashboard/src/lib/runtime-config.ts`
- `dashboard/src/lib/paas-cli.ts`

## Problem statement

The dashboard already exists as application code, but it is not yet a real K3s project tracked under `infra/k3s/projects/`.

That means:

- it is not discovered by `check-projects-structure.py`;
- it is not built by `check-kustomize-builds.sh`;
- it cannot be applied by `apply-project.sh platform-dashboard`;
- it does not yet conform to the project template and governance used by the rest of the platform.

## Target model

Keep a hybrid model:

- `dashboard/` remains the application source tree;
- `dashboard/app-contract.yaml` remains the dashboard app contract;
- `infra/k3s/projects/platform-dashboard/` becomes the tracked K3s project representation used by repo validation and deployment scripts.

This avoids treating generated render output as the canonical K3s project, while preserving the existing dashboard contract as the functional source.

## Target project profile

Recommended repo profile: `app`

Recommended namespace:

- `platform-dashboard`

Recommended namespace labels:

- `platform.scope: shared`
- `project.name: platform-dashboard`

Reasoning:

- the dashboard is a platform workload, so `platform-*` naming and shared scope fit;
- the structure should still look like an app project to pass the repo checks cleanly.

## Files to create under `infra/k3s/projects/platform-dashboard/`

Create at minimum:

- `kustomization.yaml`
- `namespace.yaml`
- `resourcequota.yaml`
- `limitrange.yaml`
- `networkpolicy-deny-all.yaml`
- `networkpolicy-allow-dns.yaml`
- `networkpolicy-allow-from-traefik.yaml`
- `configmap.yaml`
- `serviceaccount.yaml`
- `deployment.yaml`
- `service.yaml`
- `ingress.yaml`
- `clusterrole.yaml`
- `clusterrolebinding.yaml`
- `EXTERNAL-PREREQUISITES.md`

## Mapping: what comes from the app contract vs. what is K3s-specific

### Derive from `dashboard/app-contract.yaml`

These should stay aligned with the dashboard contract:

- workload name
- namespace
- image
- replicas
- service port
- health path
- ingress host
- ingress class
- requests and limits
- readiness and liveness probes

### Define explicitly in the K3s project

These should not rely on the current `shared` render output:

- resource quota
- limit range
- deny-all and allowlist network policies
- namespace labels aligned with `platform-*`
- service account and RBAC
- runtime config needed by the dashboard
- external prerequisites

## Runtime design constraints

The current dashboard is not a self-contained web app image yet.

It expects:

- `paas.sh`
- platform contracts
- `kubectl`
- Python
- a kubeconfig or equivalent cluster auth

This means the K3s project must decide how the pod gets access to:

- the platform repo or a durable copy of the required `infra/` subset;
- cluster authentication;
- writable storage if contract creation or local audit logging stays enabled.

## Recommended rollout strategy

### Phase A — tracked K3s project skeleton

Goal:

- create `infra/k3s/projects/platform-dashboard/`
- make it pass structure and kustomize checks

Validation:

- `python3 infra/scripts/ci/check-projects-structure.py`
- `bash infra/scripts/ci/check-kustomize-builds.sh`

### Phase B — read-only runtime

Goal:

- deploy the dashboard as a platform app that can read cluster/app state

Current repo state:

- write actions are controlled by dashboard permissions and Kubernetes RBAC
- the `platform-dashboard` scaffold now targets `PAAS_K8S_AUTH_MODE=incluster` first
- the K3s deployment clones the platform repo into `/platform` before the app starts
- the K3s deployment generates an in-cluster kubeconfig file for the existing `kubectl`-based runtime

Enable first:

- app list
- info/status
- events
- manifests
- logs
- doctor
- diff

Keep write features disabled until runtime and auth are settled.

### Phase C — cluster auth via ServiceAccount and RBAC

Goal:

- give the dashboard explicit cluster read access first
- add write permissions only later if needed

Recommended sequence:

1. read-only ClusterRole
2. bind to dashboard ServiceAccount
3. validate dashboard read APIs in-cluster
4. only then consider write permissions

### Phase D — repo access / write model

Decide one of:

- mounted repo checkout
- cloned repo on persistent volume
- future refactor away from direct repo filesystem dependency

Do not enable create/deploy/delete flows in-cluster until this is explicit.

### Phase E — auth-aware validation

The dashboard now supports auth middleware and `/login`.

If auth is enabled in-cluster, the generic `validate-project.sh` HTTP expectation may no longer be sufficient, because redirects can be expected.

Recommendation:

- add a dedicated `platform-dashboard` smoke check rather than relying only on the generic host smoke.

## Implementation order

1. create the tracked K3s project directory
2. add foundation manifests
3. add external prerequisites doc
4. make structure and kustomize validation pass
5. make a read-only runtime work in-cluster
6. add ServiceAccount and read-only RBAC
7. add a dedicated smoke check
8. decide repo write strategy
9. enable write/admin features only after that

## Definition of done

The onboarding is complete when all of the following are true:

- `infra/k3s/projects/platform-dashboard/` exists and is tracked;
- it has a valid `kustomization.yaml`;
- it passes structure validation;
- it passes kustomize validation;
- it can be applied with `apply-project.sh platform-dashboard`;
- its external prerequisites are documented;
- the dashboard works in-cluster at least in read-only mode;
- write/admin actions are only enabled after repo access and RBAC are explicitly designed.
