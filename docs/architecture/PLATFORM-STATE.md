# État de la plateforme

Vérifié le 2026-12-31 sur le staging et dans le code. C’est le seul document d’état :
quand un composant change, corriger ce fichier dans la même pull request.

- ✅ en place et vérifié
- 🟡 en partie
- ❌ absent

## Environnements

| Élément | État | Détail |
|---|---|---|
| dev | ✅ | K3s dans Docker (`infra/scripts/dev/up.sh`), recréé par la CI |
| staging | ✅ | `*.paas.vercite.ai`, trois serveurs OVHcloud décrits par `infra/terraform/environments/staging` |
| production | ❌ | non décidée |

## Socle

| Élément | État | Détail |
|---|---|---|
| Réseau privé et pare-feu | ✅ | une règle sur chaque serveur |
| HTTPS | ✅ | cert-manager et Let’s Encrypt |
| Isolation des projets | ✅ | namespace, quotas, réseau fermé, Pod Security |
| Haute disponibilité | ❌ | un seul serveur de contrôle, une instance par service (sauf Traefik, le DNS interne, Keycloak, le dashboard et le control plane, en double en staging), volumes liés à un serveur |
| Pods sans root | 🟡 | non imposé à PostgreSQL, Redis, Keycloak et NATS de la plateforme |
| Sondes de santé | 🟡 | pas de sonde de vie sur Alloy ni sur les workers |

## Services

| Élément | État | Détail |
|---|---|---|
| Services de la plateforme | ✅ | PostgreSQL, Redis, NATS, Keycloak dans `platform-shared` |
| Services des projets | ✅ | PostgreSQL, Redis, NATS dédiés (ADR-0016), déclarés et connectés (ADR-0017) |
| Stockage objet des projets | ✅ | service `s3` externe ; bucket et clés attribués depuis une réserve (ADR-0015) ; 5 buckets en staging, pas encore attribués |

## Déploiement

| Élément | État | Détail |
|---|---|---|
| Contrats, contrôle et rendu | ✅ | refus des contrats dangereux |
| Attente du résultat, retour arrière | ✅ | 20 versions gardées ; ne rétablit pas les données |
| Construction et déploiement au push | ✅ | dans `platform-builds`, webhook signé |
| Images sans `latest` | 🟡 | contrôlé en CI pour la plateforme ; un contrat créé dans le dashboard n’est pas contrôlé |
| CLI | 🟡 | après `paas login`, consulter, déployer, redémarrer, revenir en arrière et supprimer passent par la plateforme, sans accès au cluster (ADR-0013). Configuration, services et création demandent encore le mode local |

## Exploitation

| Élément | État | Détail |
|---|---|---|
| Consommation et logs | ✅ | Prometheus 15 jours, Loki 7 jours, collecte par Alloy |
| Métriques propres aux applications | 🟡 | déclarées dans le contrat, avec courbes et seuils (ADR-0020). En staging, aucune application n’en déclare encore |
| Alertes | ✅ | par e-mail, alerte et résolution reçues depuis le staging (`docs/operations/ALERTS.md`) |
| Modification d’une application | 🟡 | image, instances, adresse et variables depuis le dashboard ; CPU, mémoire, port et sonde seulement dans le contrat |
| Sauvegarde des bases et des fichiers | ✅ | toutes les 6 h, chiffrée, restauration vérifiée |
| Sauvegarde de l’état du cluster | ✅ | toutes les 6 h chez OVHcloud ; restaurée le 2026-12-31 dans un K3s isolé : 196 objets identiques, dont 32 secrets |
| Reconstruction après la perte d’un disque | ✅ | serveur de contrôle et disque détruits puis reconstruits, données comprises, sur des serveurs jetables (`check-server-loss.sh server`) ; jamais fait sur le staging |
| Remplacement du serveur de contrôle | ✅ | fait le 2026-12-31, disque de données conservé |
| Perte d’un worker | ✅ | worker et disque détruits puis reconstruits, données comprises, sur des serveurs jetables (`check-server-loss.sh worker`) ; jamais fait sur le staging |

## Sécurité

| Élément | État | Détail |
|---|---|---|
| Connexion | ✅ | second facteur obligatoire pour les administrateurs, blocage des essais répétés (`docs/operations/LOGIN.md`). Le journal des demandes est gardé un an en base ; les refus prononcés par le dashboard lui-même restent 7 jours dans Loki |
| Droits | ✅ | membres et rôles par projet (ADR-0019). Les comptes se créent encore dans Keycloak ; vérifié en staging avec trois comptes |
| Audit | 🟡 | auteur gardé avec chaque opération ; demandes gardées un an, refus du dashboard limités à 7 jours |
| Secrets | 🟡 | plateforme : Infisical, copiés par script ; applications : saisis dans le dashboard (ADR-0018). Ni rotation, ni détection des écarts |
