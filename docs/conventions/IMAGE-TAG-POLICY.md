# Image Tag Policy

## Rules

| Environment | Allowed tags | Examples |
|---|---|---|
| Dev (`environment: dev`) | `:dev`, mutable tags | `ghcr.io/lamallamadel/paas-dashboard:dev` |
| Staging / Production | Immutable tags only | `:sha-db03743`, `:v1.2.3` |
| Template / Example contracts | `:latest` acceptable | `ghcr.io/acme/api:latest` |
| Real deployments | Never `:latest` | — |

## Rationale

- `:dev` tags are acceptable in the dev environment because the cluster is ephemeral and images are rebuilt frequently.
- `:latest` is never acceptable for real deployments because it breaks reproducibility and rollback.
- Immutable tags (SHA-based or semver) are required for any environment where deployment stability matters.
- Template/example contracts (under `platform-contract/examples/`) may use `:latest` as illustrative placeholders.

## Enforcement

- CI does not currently enforce this policy automatically.
- Future work: add a CI check that rejects `:latest` tags in non-example deployment manifests.

## Current state

First-party images using `:dev` (acceptable for dev environment):

- `ghcr.io/lamallamadel/paas-dashboard:dev`
- `ghcr.io/lamallamadel/paas-control-plane:dev`
- `ghcr.io/lamallamadel/ghost-registry:dev`
- `ghcr.io/lamallamadel/ghost-marketplace:dev`

First-party image using immutable tag (target state):

- `ghcr.io/lamallamadel/paas-keycloak:sha-db03743`
