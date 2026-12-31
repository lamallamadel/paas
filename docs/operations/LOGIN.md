# Connexion à la plateforme

Les comptes sont dans le realm `paas` de Keycloak, décrit par `infra/k3s/projects/platform-shared/auth/`.

## Règles
- **Second facteur** : obligatoire pour `platform-admin`. À la première connexion, Keycloak affiche un QR code à scanner avec une application d’authentification. Les autres comptes peuvent en activer un, il leur est alors demandé aussi.
- **Essais répétés** : après 5 échecs, le compte est bloqué une minute, puis de plus en plus longtemps, 15 minutes au maximum. Jamais pour toujours : n’importe qui pourrait sinon fermer le compte d’un administrateur.
- **Durée** : le dashboard redemande une connexion 10 heures après la précédente.
- **Journal** : Keycloak garde 90 jours les connexions, les échecs et les changements de second facteur.
- **Administration de Keycloak** : `/admin/` n’est pas accessible depuis Internet.

## Depuis un terminal
```bash
paas login dashboard.paas.vercite.ai   # ouvre une page de connexion, avec le second facteur
paas ps
paas deploy <application>              # attend le résultat
paas logout
```
La CLI a les droits du compte, ni plus ni moins, et n’a besoin ni de `kubectl` ni d’un accès au cluster. La session est gardée dans `~/.paas/auth.json`, lisible par vous seul. `paas auth local` revient au mode local, avec un kubeconfig.

## Téléphone perdu
Vérifiez d’abord que la demande vient bien de la personne : tant qu’elle n’a pas réenregistré un téléphone, le mot de passe suffit pour en enregistrer un.
```bash
export KUBECONFIG=.kube/paas-staging.yaml PAAS_ENV=staging
bash infra/scripts/auth/reset-second-factor.sh paas-admin
```

## Administrer Keycloak
```bash
kubectl -n platform-shared exec -it deploy/auth -- bash
export HOME=/tmp
K=/opt/keycloak/bin/kcadm.sh
$K config credentials --server http://127.0.0.1:8080 --realm master --user "$KEYCLOAK_ADMIN" --password "$KEYCLOAK_ADMIN_PASSWORD"
$K get events -r paas -q max=20          # connexions récentes
$K get users -r paas --fields username
```

## Ce que fait un déploiement
Le Job `provision-paas-realm` est relancé par `apply-project.sh platform-shared` :
- les réglages et les clients sont remplacés par ceux du dépôt ;
- les comptes sont conservés avec leur second facteur ; leur mot de passe redevient celui d’Infisical ;
- le parcours de connexion `paas-browser-v1` est créé une seule fois. Pour le modifier, changez son nom : les sessions ouvertes sont alors fermées.

Les realms des projets ne sont pas concernés par ces règles.
