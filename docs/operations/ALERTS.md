# Alertes

Prometheus vérifie les règles, Alertmanager envoie un e-mail en staging. En dev, rien n’est envoyé.

| Alerte | Quand |
|---|---|
| `ServeurEnPanne` | un serveur ne répond plus depuis 5 minutes |
| `ServiceIndisponible` | il manque une instance depuis 10 minutes |
| `RedemarragesEnBoucle` | plus de 3 redémarrages en 30 minutes |
| `DisquePresquePlein` | disque d’un serveur rempli à plus de 85 % |
| `SauvegardeEnRetard` | aucune sauvegarde réussie depuis 26 heures |
| `CertificatBientotExpire` | moins de 14 jours, alors qu’il est renouvelé à 30 |
| `MesureEnPanne` | Prometheus ne peut plus lire une source, ou les mesures d’une application |
| `ConfigurationPrometheusRefusee` | Prometheus garde une ancienne configuration depuis 10 minutes |
| `SeuilDepasse` | un seuil déclaré par une application est dépassé (`metrics` de son contrat) |

Un e-mail regroupe les alertes du même type. Il est répété toutes les 12 heures, puis un dernier annonce la fin.

## Si tout est arrêté
Un cluster en panne ne peut pas écrire. Le workflow `staging-watch` visite les sites depuis GitHub
deux fois par heure ; GitHub prévient par e-mail quand il échoue. GitHub peut retarder ces visites, et les suspend
après 60 jours sans activité dans le dépôt public.

## Réglages
- Règles : `infra/k3s/projects/platform-observability/prometheus/configmap.yaml`.
- Chaque règle a un scénario dans `infra/scripts/ci/alerts.test.yml`, vérifié par `test_alerts.py`.
- Envoi : Resend. Sans domaine vérifié, il n’écrit qu’à l’adresse du compte. L’adresse et la clé, limitée à l’envoi,
  sont dans Infisical : `PLATFORM_ALERT_EMAIL` et `PLATFORM_ALERT_EMAIL_PASSWORD`.
- OVHcloud bloque les ports 25, 465 et 587 en sortie : l’envoi passe par le port 2587 de Resend, chiffré lui aussi.
- Après un changement de règle : `apply-project.sh platform-observability`. Prometheus la recharge seul en deux minutes environ.

## Essayer l’envoi
```bash
kubectl -n platform-observability exec deploy/alertmanager -c alertmanager -- \
  amtool --alertmanager.url=http://127.0.0.1:9093 alert add alertname=Essai --annotation='summary="Ceci est un essai."'
kubectl -n platform-observability logs deploy/alertmanager -c alertmanager | grep Notify
```
L’e-mail part après une minute. `Notify attempt failed` signale un échec ; le compteur
`alertmanager_notifications_total` compte aussi les essais en cours, donc il ne prouve pas l’envoi.

## Non couvert
- L’échec de l’envoi lui-même, par exemple une clé révoquée.
- La copie de l’état de K3s vers le stockage objet.
