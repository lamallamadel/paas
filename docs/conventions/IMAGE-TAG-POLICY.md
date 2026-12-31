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

`infra/scripts/ci/check-image-tags.py` runs in CI:

- everywhere under `infra/k3s`: a tag is required, and `:latest` is refused;
- in the built staging manifests and `infra/platform-contract/staging`: our images need `sha-<commit>`,
  `vX.Y.Z` or a digest, and the images of others need a version.

Not checked: the contracts created from the dashboard. Each deployment still records the digest that
really runs, so a rollback finds the same image.

The base manifests use `:dev`; `infra/k3s/environments/staging` replaces it.
