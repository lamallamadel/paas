# PaaS Control Plane

This service is the target product boundary for the PaaS.

It replaces the long-term product dependency on:

Dashboard -> shell -> Python -> kubectl

with:

Dashboard / CLI -> Control Plane API -> Operation Worker / Reconciler -> Adapters

## Status

Active transitional control-plane.

Validated scope:
- Dashboard API routes use the control-plane boundary for migrated surfaces.
- Mutating HTTP requests are enqueued as operations.
- The operations worker executes accepted operations.
- Runtime calls are isolated behind control-plane adapters.

Known remaining structural debt:
- `infra/scripts` remains the real operational engine.
- Production control-plane routes no longer consume `legacy_runtime.py`, `script_runtime.py`, `paas.sh`, or `paas_json.py`.
- `paas.sh` and `paas_json.py` remain present as transitional repo/runtime assets, but are guarded against production control-plane re-entry.
- Validators, renderers, `kubectl`, and `build.sh` remain used directly by typed control-plane modules.
- The runtime mirror under `infra/k3s/projects/platform-dashboard/runtime` still exists.
- CLI convergence is not complete.

## Responsibilities

- expose a typed API for product operations
- resolve identity and permissions
- create durable operations
- validate inputs before execution
- route execution through adapters
- provide operation status, logs and results

## Authentication and authorization

Every route except `/health` needs a bearer token.

- The dashboard signs one HS256 token per call, valid for 60 seconds, with the user's id, name and platform roles. The key is derived from `NEXTAUTH_SECRET`, which both workloads already receive.
- The control plane verifies the token and applies permissions itself (`auth.py`). Unknown routes and operation types are refused.
- Changing a platform app or project, running or reconciling operations by hand, and choosing a file path (`outputPath`, `projectPath`) need `platform-admin`.
- Operations record the verified user in `actor` and `actorName`.

The server does not start without `NEXTAUTH_SECRET`. For local work, `PAAS_CONTROL_PLANE_AUTH_MODE=disabled` is accepted on a loopback host only.

For operator checks, print an admin token from inside the pod:

```bash
kubectl -n platform-dashboard exec deploy/paas-control-plane -c paas-control-plane -- \
  python3 /platform/control-plane/scripts/issue-token.py
```

## Non-goals

- it is not a Dashboard UI
- it is not a shell wrapper
- it must not write product state only to ephemeral runtime storage
- it must not duplicate Dashboard API route logic

## Initial API Contract

See:

control-plane/openapi.yaml

## Legacy transition

Legacy scripts remain temporarily available through a contained adapter only.

The product path must converge to:

Dashboard -> Control Plane API
CLI       -> Control Plane API

## P0 Closure State

As of `cf1b43e`, the production control-plane no longer consumes the legacy runtime wrappers.

Direct control-plane ownership now covers:

- app/project readonly flows: info, status, events, health, metrics, manifests, doctor and diff;
- app logs and logs-follow;
- app/project operation execution: build, deploy, restart, refresh and delete;
- async operation lifecycle through the operation store and worker.

The following files are intentionally still present but are not production control-plane consumers:

- `control-plane/src/paas_control_plane/legacy_runtime.py`
- `control-plane/src/paas_control_plane/script_runtime.py`
- `infra/scripts/paas/paas.sh`
- `infra/scripts/paas/paas_json.py`

Regression protection is enforced by:

- `control-plane/tests/check-no-legacy-runtime-consumers.sh`
- `.github/workflows/repo-validation.yml`
- `infra/scripts/ci/check-control-plane-boundaries.sh`
- `control-plane/tests/check-openapi-routes.sh`

Do not delete `paas.sh` or `paas_json.py` as part of this tranche. Their removal requires a separate inventory of remaining CLI, infra script, generated runtime, and documentation dependencies.
