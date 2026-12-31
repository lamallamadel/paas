# ADR-0005 — Federal Console comme canon UX du dashboard PaaS

## Statut

Accepté, appliqué en partie. L’affichage a été simplifié depuis : le code fait foi pour les écrans.

## Contexte

L’analyse du mock **Federal PaaS Console** fourni montre deux éléments structurants :

1. **La page de login** n’est pas un simple écran d’authentification technique.
   Elle met en scène :
   - une **entrée par l’identité fédérée** ;
   - un **contexte de confiance explicite** ;
   - une montée en assurance progressive :
     fournisseur d’identité → authentification → MFA → accès ;
   - une narration produit centrée sur :
     - Zero Trust,
     - FIDO2 / Passkey,
     - fédération OIDC / SAML2,
     - politique explicite,
     - sécurité visible.

2. **La page principale `index`** n’est pas une simple app d’admin.
   Elle exprime un concept de console plus large :
   - une **console opérateur fédérale** ;
   - organisée par **couches de réalité** et non par simple CRUD ;
   - avec une séparation lisible entre :
     - Infrastructure Reality,
     - Federated Control Plane,
     - SaaS Business Management ;
   - et une présence continue du **contexte opératoire** :
     application, version, tenant, environnement, rôle, décisions.

Le mock ne décrit donc pas seulement un style visuel.
Il décrit une **doctrine d’interface** pour le PaaS.

## Problème

Le dashboard actuel du repo, même après intégration de Keycloak et du RBAC, reste principalement structuré comme :
- une application Next.js orientée endpoints et pages techniques ;
- un wrapper fonctionnel du control plane ;
- une surface utilitaire correcte, mais pas encore alignée avec le concept de **Federal Console**.

Sans décision explicite :

- le dashboard risque de dériver vers une UI d’admin générique ;
- la page de login peut rester traitée comme une simple nécessité technique ;
- la hiérarchie produit entre identité, contexte, réalité système et action opérateur peut rester implicite ;
- l’expérience utilisateur peut être incohérente entre :
  - auth,
  - shell principal,
  - lecture de l’état réel,
  - gouvernance des actions.

## Décision

Nous décidons d’adopter le **mock Federal PaaS Console** comme **référence canonique UX et conceptuelle** du dashboard PaaS, avec les principes suivants.

### 1. Le dashboard est une console fédérale, pas une app d’admin générique

Le dashboard doit être conçu comme une **console opérateur du PaaS global**.

Cela implique :
- une lecture transverse de la plateforme ;
- une logique de supervision et de gouvernance ;
- une interface qui met d’abord en avant :
  - le contexte,
  - la réalité système,
  - les politiques,
  - les décisions,
  - puis les actions.

### 2. L’identité est le point d’entrée produit du control plane

La page de login n’est pas un écran annexe.
Elle fait partie du produit.

Elle doit exprimer :
- que l’accès au PaaS passe par une **identité fédérée** ;
- que l’opérateur entre dans un espace gouverné ;
- que la sécurité, la politique et l’assurance d’identité sont visibles avant l’accès.

Le login doit donc rester :
- orienté **Keycloak / OIDC** côté implémentation repo-first ;
- mais orienté **Federal Access Experience** côté UX.

### 3. Le shell principal doit être structuré par couches de lecture du réel

La structure du dashboard doit être organisée autour de questions opératoires claires, inspirées du mock :

- **Infrastructure Reality** → le système tourne-t-il réellement ?
- **Federated Control Plane** → que permet ou interdit la gouvernance ?
- **SaaS Business Management** → quel est l’impact métier / tenant / produit ?

La navigation principale ne doit pas être pensée d’abord comme une arborescence technique de pages,
mais comme une **lecture progressive de la réalité de la plateforme**.

### 4. Le contexte doit être visible en permanence

Le mock montre que le contexte n’est pas secondaire.

Les éléments suivants doivent être visibles ou rapidement accessibles dans le shell :
- environnement ;
- application / objet courant ;
- version ;
- tenant / organisation ;
- rôle utilisateur ;
- état global ;
- signaux de risque / alertes ;
- décision ou politique applicable.

Le dashboard doit rester un **espace contextualisé**, pas une suite d’écrans isolés.

### 5. Les actions doivent rester subordonnées à la lecture et à la gouvernance

Le mock ne met pas les actions destructives au centre.
Il met au centre :
- l’état ;
- la topologie ;
- les signaux ;
- les décisions ;
- puis l’action autorisée.

Nous retenons donc le principe suivant :
- **read / diagnose first** ;
- **act second** ;
- **act only under explicit policy and RBAC**.

Cela aligne la UX avec ADR-0003 et ADR-0004.

### 6. Le ton visuel doit rester “high-trust, operator-grade, policy-aware”

Le style exprimé par le mock doit servir de direction :
- densité maîtrisée ;
- contraste élevé ;
- ton sobre ;
- signaux de sécurité visibles ;
- badges, statuts, context pills, indicators, layers, verdicts ;
- esthétique premium, mais sans dériver vers un marketing page.

Le but n’est pas de recopier pixel par pixel le mock,
mais d’en retenir la **grammaire visuelle et conceptuelle**.

## Portée

Cet ADR couvre :

- la page de login ;
- le shell global du dashboard ;
- la structure de navigation primaire ;
- la hiérarchie visuelle des modules ;
- la présence du contexte, du rôle, de l’environnement et des décisions ;
- l’alignement produit entre auth, lecture, gouvernance et action.

Cet ADR ne couvre pas encore :
- le design system complet ;
- le détail composant par composant ;
- la charte iconographique exhaustive ;
- le mapping final page → composant → route.

## Conséquences

### Positives

- donne une direction produit claire pour le dashboard ;
- évite la dérive vers une simple UI d’administration technique ;
- aligne l’UX avec l’identité fédérale et le RBAC déjà introduits ;
- structure mieux la roadmap front ;
- renforce la cohérence entre login, shell, modules et gouvernance ;
- permet d’assumer une vraie posture de **control plane operator console**.

### Négatives

- impose une discipline UX plus exigeante ;
- peut demander une refonte partielle du shell actuel ;
- augmente le niveau d’ambition du front dashboard ;
- nécessite une clarification plus fine des modules, contextes et états cibles.

## Alternatives rejetées

### Conserver une UI purement utilitaire orientée pages techniques

Rejeté car :
- cohérent techniquement à court terme,
- mais insuffisant produit,
- et non aligné avec la notion de Federal Console.

### Traiter la page de login comme un simple redirect technique vers Keycloak

Rejeté car :
- minimise le rôle produit de l’identité ;
- casse la continuité de l’expérience ;
- ne rend pas visible la nature fédérée et gouvernée de l’accès.

### Reproduire le mock à l’identique sans adaptation repo-first

Rejeté car :
- le mock est une référence conceptuelle, pas une vérité d’implémentation ;
- le repo doit rester source de vérité technique ;
- l’alignement doit être progressif et gouverné.

## Invariants

- le dashboard reste le **wrapper opérateur** du control plane ;
- il ne devient pas un control plane parallèle ;
- l’identité fédérale reste gouvernée par Keycloak ;
- le RBAC reste appliqué côté UI et API ;
- la lecture du réel prime sur la mise en scène ;
- le contexte doit toujours être explicite ;
- les actions sensibles ne doivent jamais être présentées sans cadre d’autorisation visible ;
- l’implémentation reste **repo-first**.

## Plan d’implémentation

### Phase 1 — Canon UX explicite

- référencer le mock Federal Console dans la documentation dashboard ;
- expliciter les principes shell / auth / context / modules ;
- fixer les zones stables :
  - login,
  - sidebar,
  - header,
  - module shell,
  - context pills,
  - user status.

### Phase 2 — Alignement login

- transformer la page login actuelle en vraie entry page produit ;
- conserver Auth.js / Keycloak en backend d’auth ;
- introduire :
  - contexte d’accès,
  - sécurité visible,
  - rappel de politique,
  - état de session plus explicite.

### Phase 3 — Alignement shell principal

- refondre le layout principal selon la logique Federal Console ;
- introduire :
  - navigation par couches,
  - breadcrumb clair,
  - contexte environnement / rôle / objet,
  - signaux de santé et d’alerte.

### Phase 4 — Alignement modules

- réorganiser les vues existantes autour des trois axes :
  - Infrastructure Reality,
  - Federated Control Plane,
  - SaaS Business Management ;
- positionner logs / events / manifests / doctor / diff dans cette logique.

### Phase 5 — Alignement gouvernance UX

- rendre visibles les permissions utilisateur ;
- afficher les décisions/verdicts là où les actions sont proposées ;
- harmoniser read-only, forbidden, conditional et allowed avec ADR-0004.

## État cible

À terme, le dashboard PaaS doit être perçu comme :

- une **Federal Console** ;
- une surface de lecture et de gouvernance avant d’être une surface d’action ;
- un point d’entrée fédéré et contextualisé ;
- une interface où identité, environnement, politiques, décisions et réalité système sont lisibles immédiatement.

## Références

- `docs/architecture/ADR-0003-federal-identity-keycloak.md`
- `docs/architecture/ADR-0004-platform-rbac-and-action-governance.md`
- `docs/dashboard/README.md`
- `docs/dashboard/DASHBOARD-ROADMAP.md`
- mock fourni :
  - `auth.html`
  - `index.html`
  - `auth.js`
  - `app.js`
