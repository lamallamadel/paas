# Project Template

Ce dossier sert de template pour onboarder un nouveau projet sur la plateforme.

Chaque projet doit suivre ce pattern minimal :

- namespace dédié
- resource quotas
- limit ranges
- network policies
- deployment
- service
- ingress si exposition externe

Structure attendue :

project-name/
  namespace.yaml
  quotas.yaml
  limits.yaml
  networkpolicy.yaml
  deployment.yaml
  service.yaml
  ingress.yaml (optionnel)

Règles :

1. Un projet = un namespace.
2. Pas de privilèges cluster dans les manifests projet.
3. Les secrets ne doivent pas être committés avec de vraies valeurs.
4. Toute app qui consomme des secrets doit :
   - documenter ses prérequis dans `EXTERNAL-PREREQUISITES.md`
   - déclarer un `secretName` Kubernetes stable
   - ajouter son mapping dans `infra/secrets/catalog.dev.yaml`
   - être synchronisée via `infra/scripts/secrets/`
5. L’ingress doit passer par Traefik.
6. Les policies réseau doivent partir d’un deny-all.

Les projets existants doivent progressivement converger vers ce modèle.

Standard runtime minimal attendu pour `deployment.yaml` :
- labels Kubernetes homogènes (`app.kubernetes.io/*`, `platform.scope`, `project.name`, `environment`)
- `imagePullPolicy` explicite
- `readinessProbe` et `livenessProbe`
- `resources.requests` / `resources.limits`
- `securityContext` minimal au niveau pod et conteneur quand compatible
- port nommé (`http`) pour éviter les targetPort numériques implicites
