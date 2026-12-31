# ADR-0003 — Intégration de l’identité fédérale (Keycloak) dans le PaaS

## Statut
Accepté et appliqué : Keycloak est la seule connexion du dashboard. La double authentification n’est pas activée.

## Contexte
Le repo `paas` est une plateforme PaaS self-hosted structurée autour de :
- un repo déclaratif comme source of truth
- un cluster K3s multi-projets
- une CLI opérateur (`infra/scripts/paas/paas.sh`)
- des manifests Kubernetes standardisés
- des contrats applicatifs
- un dashboard servant de surface opérateur

Le dashboard existe déjà comme wrapper de la CLI et du runtime plateforme.
Le système d’identité fédérale existe déjà via Keycloak.
Une intégration partielle NextAuth/Auth.js est amorcée dans le dashboard, mais elle n’est pas encore alignée avec :
- la vision produit globale du PaaS
- le rôle du dashboard comme console fédérale
- le besoin de gouvernance d’accès
- la doctrine repo-first

## Problème
Le PaaS ne possède pas encore :
- une identité fédérale intégrée de bout en bout
- un modèle d’accès opérateur cohérent
- une sécurisation explicite du control plane UI
- une expérience login/session/logout alignée avec la Federal Console cible

En conséquence :
- le dashboard peut exister en mode non sécurisé
- les rôles ne gouvernent pas encore les actions
- l’identité reste un workstream inachevé
- la vision produit et l’implémentation restent partiellement dissociées

## Décision
Nous décidons que :

### 1. Keycloak devient l’autorité d’identité unique du PaaS
Keycloak est retenu comme :
- source d’identité fédérale
- point d’entrée SSO
- émetteur des claims utilisateurs et rôles
- base des futures politiques d’autorisation

### 2. Le dashboard devient le client OIDC officiel du control plane
Le dashboard implémente l’authentification via Auth.js / NextAuth et agit comme :
- client OIDC confidentiel
- surface de login/logout
- gestionnaire de session applicative
- point de contrôle d’accès UI

### 3. L’authentification est gérée au niveau applicatif
L’auth est portée au niveau du dashboard lui-même, pas au niveau Traefik comme mécanisme principal.
Traefik reste une couche réseau/ingress, non le gestionnaire d’identité principal du control plane.

### 4. Le modèle repo-first est maintenu
Aucune intégration d’identité ne doit reposer sur :
- patch live cluster non représenté dans le repo
- contournement runtime manuel
- divergence repo/runtime durable

Toute configuration cible doit être représentée dans :
- les manifests
- la config dashboard
- les secrets de déploiement
- la documentation d’exploitation

### 5. Le dashboard reste un wrapper du control plane
L’intégration Keycloak ne doit pas transformer le dashboard en second control plane parallèle.
Le dashboard reste un wrapper UI du système existant :
- CLI `paas.sh`
- contrats applicatifs
- kubeconfig in-cluster
- manifests versionnés

### 6. Le mock “Federal PaaS Console” devient la référence UX
Le mock console est traité comme :
- référence visuelle et structurelle
- cible UX de la console fédérale
- non comme logique runtime finale

## Portée
Cette décision impacte :
- `dashboard/`
- `infra/k3s/projects/platform-dashboard/`
- `docs/dashboard/`
- `docs/architecture/`

## Conséquences

### Positives
- identité fédérale unifiée
- base solide pour RBAC plateforme
- cohérence entre vision Federal Console et implémentation réelle
- dashboard sécurisé comme surface officielle du control plane
- trajectoire claire vers un opérateur PaaS gouverné

### Négatives
- dépendance explicite à Keycloak
- complexité supplémentaire de configuration OIDC
- nécessité de gérer les secrets et claims proprement
- besoin de clarifier le mode auth ON/OFF en dev et en prod

## Alternatives rejetées

### Auth uniquement via Traefik
Rejeté :
- contrôle trop grossier
- peu adapté à la gouvernance fine de la console
- séparation trop faible entre identité et application

### Auth maison spécifique dashboard
Rejeté :
- redondant avec Keycloak existant
- dette de sécurité inutile
- incohérent avec la stratégie fédérale

### Rester sans auth en dev
Rejeté comme cible structurelle :
- masque les problèmes de trajectoire produit
- retarde le vrai modèle d’identité
- entretient une divergence entre démo et système cible

## Invariants
Les règles suivantes ne doivent pas être violées :
- repo = source of truth
- pas de mutation runtime non représentée dans le repo
- Keycloak = autorité d’identité
- dashboard = wrapper du control plane
- secrets jamais committés en clair
- aucune duplication inutile de logique Kubernetes dans l’UI

## Plan d’implémentation
### Phase 1 — OIDC minimal fonctionnel
- configuration complète du provider Keycloak
- secret Auth.js obligatoire
- login / callback / session / logout

### Phase 2 — Alignement UX Federal Console
- remplacement de la page login actuelle
- intégration du shell visuel cible
- affichage utilisateur/session dans le header

### Phase 3 — Gouvernance d’accès
- extraction des rôles depuis Keycloak
- mapping rôles → permissions dashboard
- sécurisation des routes et actions

### Phase 4 — Alignement docs / manifests / exploitation
- mise à jour roadmap
- clarification des prérequis
- documentation opérateur

## État cible
À l’issue de cette ADR :
- le dashboard est la console fédérale authentifiée du PaaS
- l’accès anonyme n’est plus le mode cible
- la session utilisateur est stable et explicite
- Keycloak gouverne l’identité de la plateforme
- la suite logique est la formalisation du RBAC plateforme

## Références
- `docs/architecture/ADR-0002-paas-dashboard-plan.md`
- `docs/dashboard/README.md`
- `dashboard/src/lib/auth.ts`
- `dashboard/src/middleware.ts`
- `dashboard/src/app/api/auth/[...nextauth]/route.ts`
