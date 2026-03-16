# K3s Platform Architecture

## Cluster
Provider: Hetzner  
Runtime: K3s  
Ingress: Traefik  

Nodes:
- control-plane: paas-dev-cp-1
- workers: paas-dev-wk-1, paas-dev-wk-2

## Layout

infra/k3s
├─ base
│  └─ platform primitives
├─ ops
│  └─ operational tooling (ex: headlamp)
└─ projects
   └─ onboarded workloads

## Platform scopes

### base
Cluster primitives and shared rules.

### ops
Operational components used to manage the cluster.

Current components:
- headlamp

### projects
Application workloads isolated per namespace.

Current projects:
- project-ghost-registry
- project-ghost-deployments
- project-pilot

## Exposure model

External traffic:
Traefik Ingress → service → pod

No direct node exposure.

## Namespace rules

Every project must contain:
- namespace
- limitrange
- resourcequota
- networkpolicy (deny-all default)

## Image policy

Images must come from:
- GHCR
- trusted registries

ImagePullSecrets handled per namespace.
