# Labeling Standard

## Labels minimaux pour ressources K8s
- app.kubernetes.io/name
- app.kubernetes.io/part-of
- app.kubernetes.io/component
- app.kubernetes.io/managed-by
- platform.scope
- project.name
- environment

## Exemple
- app.kubernetes.io/name: api
- app.kubernetes.io/part-of: pilot
- app.kubernetes.io/component: backend
- app.kubernetes.io/managed-by: kustomize
- platform.scope: project
- project.name: pilot
- environment: dev
