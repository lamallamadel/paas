# ADR-0004 — RBAC plateforme et gouvernance des actions du PaaS

## Statut
Accepté, appliqué en partie. Les quatre rôles sont contrôlés par le dashboard et par le control plane,
mais ils valent pour tous les projets : le « périmètre autorisé » de l’opérateur n’existe pas encore.

## Contexte
Le PaaS expose déjà un ensemble d’actions opératoires via la CLI et le dashboard :
- lecture d’état
- consultation des logs et events
- validation
- rendu des manifests
- déploiement
- redémarrage
- création d’applications
- suppression potentielle
- accès à des informations runtime sensibles

Avec l’introduction de Keycloak comme identité fédérale, l’étape suivante n’est pas seulement l’authentification.
Il faut formaliser :
- qui peut voir quoi
- qui peut exécuter quoi
- quelles actions doivent rester read-only
- comment le dashboard gouverne les actions sans réimplémenter tout le control plane

## Problème
Sans RBAC explicite :
- toute session authentifiée risque d’avoir trop de pouvoir
- la console ne distingue pas observabilité, exploitation et administration
- les futures actions critiques ne sont pas gouvernées
- le dashboard ne peut pas jouer son rôle de control plane UI sécurisé

## Décision
Nous décidons d’introduire un RBAC plateforme explicite, gouverné par les rôles Keycloak et appliqué dans le dashboard.

## Modèle de rôles initial

### `platform-admin`
Peut :
- accéder à toutes les vues
- créer, valider, rendre, déployer, redémarrer, supprimer
- consulter les manifests, logs, events, doctor, diff
- gérer les opérations transverses du control plane

### `operator`
Peut :
- consulter l’état global
- valider, rendre, déployer, redémarrer
- consulter logs, events, manifests, doctor, diff
- agir sur les workloads dans le périmètre autorisé
Ne peut pas :
- modifier les règles d’identité
- réaliser des actions structurelles réservées admin

### `auditor`
Peut :
- consulter état, logs, events, manifests, doctor, diff
- accéder au read-only dashboard
Ne peut pas :
- déployer
- redémarrer
- créer
- supprimer

### `viewer`
Peut :
- lire la liste des applications
- consulter l’état synthétique et les vues non sensibles
Ne peut pas :
- exécuter des actions opératoires
- consulter les vues ou ressources jugées sensibles

## Gouvernance des actions
Les actions du dashboard sont classées en quatre catégories :

### 1. Lecture simple
Exemples :
- liste des apps
- vue d’ensemble
- statut synthétique
- health
Accès :
- viewer
- auditor
- operator
- platform-admin

### 2. Lecture sensible / diagnostic
Exemples :
- logs
- events
- doctor
- manifests
- diff
Accès :
- auditor
- operator
- platform-admin

### 3. Actions opératoires
Exemples :
- validate
- render
- deploy
- restart
Accès :
- operator
- platform-admin

### 4. Actions structurelles / destructives
Exemples :
- create app
- remove app
- changement de configuration structurante
Accès :
- platform-admin uniquement

## Principes d’application

### 1. RBAC UI + API
Le RBAC ne doit pas être purement visuel.
Les contrôles doivent s’appliquer :
- dans l’interface
- dans les routes API dashboard

### 2. Read-only explicite
L’absence de permission doit produire :
- masquage ou désactivation des actions dans l’UI
- refus explicite côté API

### 3. Pas de réimplémentation du control plane
Le dashboard continue de déléguer à la CLI et au système existant.
Le RBAC gouverne l’accès aux actions, pas une nouvelle logique d’exécution autonome.

### 4. Claims Keycloak comme source
Les rôles sont lus depuis Keycloak.
Le dashboard ne définit pas une autorité de rôles indépendante.

## Portée
Cette décision impacte :
- `dashboard/src/lib/auth.ts`
- `dashboard/src/lib/action-guard.ts`
- `dashboard/src/lib/*` liés aux permissions
- `dashboard/src/app/api/**`
- `dashboard/src/components/**`
- la documentation de sécurité et d’exploitation

## Conséquences

### Positives
- séparation claire des responsabilités
- console plus sûre
- base pour audit et gouvernance
- trajectoire compatible multi-opérateurs
- cohérence entre identité et action

### Négatives
- complexité fonctionnelle accrue
- besoin de maintenir un mapping clair claims → permissions
- nécessité de tester chaque route/action

## Alternatives rejetées

### Tout donner à tout utilisateur authentifié
Rejeté :
- trop dangereux
- contraire à la vocation de console fédérale

### RBAC seulement visuel
Rejeté :
- contournable
- insuffisant pour une surface opératoire réelle

### RBAC Kubernetes natif uniquement
Rejeté comme unique mécanisme :
- niveau d’abstraction trop bas pour l’UX du dashboard
- le dashboard doit raisonner en actions PaaS, pas seulement en verbes Kubernetes

## Invariants
- Keycloak porte les rôles
- le dashboard applique les permissions
- les actions critiques ne sont jamais ouvertes par défaut
- les contrôles doivent exister côté UI et API
- le mode read-only reste un concept explicite et durable

## Plan d’implémentation
### Phase 1
- formaliser le mapping rôles → permissions
- exposer les rôles dans la session Auth.js

### Phase 2
- protéger les routes API
- protéger les composants et boutons d’action

### Phase 3
- formaliser les messages d’accès refusé
- enrichir la documentation opérateur

### Phase 4
- préparer une extension future vers scopes projet / tenant

## État cible
À l’issue de cette ADR :
- la console fédérale ne gère pas seulement l’identité, mais aussi l’autorisation
- le dashboard devient une surface opératoire gouvernée
- la CLI reste la source of truth d’exécution
- le PaaS gagne une vraie couche de contrôle d’accès cohérente

## Références
- `docs/architecture/ADR-0003-federal-identity-keycloak.md`
- `docs/architecture/ADR-0002-paas-dashboard-plan.md`
- `dashboard/src/lib/action-guard.ts`
- `dashboard/src/app/api/`
