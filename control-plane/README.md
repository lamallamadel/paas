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
- `paas.sh`, `paas_json.py`, validators and `kubectl` are still used behind adapters.
- The runtime mirror under `infra/k3s/projects/platform-dashboard/runtime` still exists.
- CLI convergence is not complete.

## Responsibilities

- expose a typed API for product operations
- resolve identity and permissions
- create durable operations
- validate inputs before execution
- route execution through adapters
- provide operation status, logs and results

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
