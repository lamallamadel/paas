# K3s Platform Roadmap

## Current state
- no cluster running: local dev and OVHcloud staging to come (ADR-0014)
- Traefik ingress active
- project-ghost-registry deployed
- project-ghost-deployments deployed
- project-pilot present in repo
- Headlamp deployed as ops component
- Headlamp repo source of truth moved to manifests

## Immediate priorities
1. keep repo aligned with live cluster state
2. stabilize Headlamp read-only RBAC
3. document target structure directly in infra/k3s
4. avoid unmanaged drift from one-off cluster patches

## Short-term target
- base = shared cluster primitives
- ops = operational tooling only
- projects = one folder per onboarded workload
- each project owns its namespace-level manifests
- ingress exposure remains standardized through Traefik

## Rules to preserve
- no project workload in system namespaces
- no undocumented live-only change
- no hidden Helm ownership for components managed by repo manifests
- network exposure must stay explicit

## Next documentation targets
- refine infra/k3s/README.md
- refine infra/k3s/projects/README.md
- add per-component notes only when they reflect real deployed state
