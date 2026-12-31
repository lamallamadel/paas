# Décisions d’architecture

L’état des composants est dans [PLATFORM-STATE.md](./PLATFORM-STATE.md), la suite dans [PLATFORM-ROADMAP.md](./PLATFORM-ROADMAP.md).

| ADR | Sujet | Statut |
|---|---|---|
| [0001](./ADR-0001-platform-foundation.md) | Fondation de la plateforme | appliqué ; fournisseur remplacé par 0014, stockage objet par 0015 |
| [0002](./ADR-0002-paas-dashboard-plan.md) | Premier dashboard | remplacé par 0013 |
| [0003](./ADR-0003-federal-identity-keycloak.md) | Identité avec Keycloak | appliqué |
| [0004](./ADR-0004-platform-rbac-and-action-governance.md) | Rôles et droits | appliqué, précisé par l’ADR-0019 |
| [0005](./ADR-0005-console-ux-dashboard.md) | Style de la console | en partie |
| [0006](./ADR-0006-dev-local-hostnames-and-operator-interface-exposure.md) | Adresses `*.dev.local` | appliqué en dev |
| [0007](./ADR-0007-federated-operator-control-plane-and-governed-actions.md) | Actions contrôlées et tracées | en partie : audit gardé 7 jours |
| [0008](./ADR-0008-auth-hostname-contract-and-infisical-secret-authority.md) | Adresse de connexion et autorité des secrets | appliqué |
| [0011](../adr/ADR-0011-auth-secrets-and-keycloak-hardening.md) | Secrets et cycle de vie de Keycloak | en partie |
| [0012](../adr/ADR-0012-zero-deployment-contract-auth-dashboard.md) | Déploiement depuis zéro | appliqué |
| [0013](../adr/ADR-0013-control-plane-refoundation-and-legacy-cli-containment.md) | Control plane | en partie : la CLI l’utilise après `paas login`, sauf pour la configuration, les services et la création |
| [0014](./ADR-0014-ovhcloud-and-environments.md) | OVHcloud et environnements | appliqué |
| [0015](./ADR-0015-object-storage.md) | Stockage objet | appliqué |
| [0016](./ADR-0016-dedicated-services.md) | Services dédiés à chaque projet | appliqué |
| [0017](./ADR-0017-service-requirements.md) | Services déclarés par les applications | appliqué |
| [0018](./ADR-0018-app-secrets.md) | Secrets saisis dans le dashboard | appliqué |
| [0019](./ADR-0019-project-members.md) | Membres et rôles des projets | appliqué |
| [0020](./ADR-0020-app-metrics.md) | Mesures publiées par les applications | appliqué |

Les numéros 0009 et 0010 n’ont jamais été utilisés dans ce dépôt.
Un nouvel ADR va dans `docs/architecture/` et s’ajoute à ce tableau.
