# Platform App Contract (v2)

Objectif :
décrire une application via un contrat déclaratif unique, puis générer un bundle Kubernetes standard via les renderers de la plateforme.

Le contract sert à :
- normaliser les workloads applicatifs
- éviter la duplication de manifests YAML
- centraliser validation + rendering
- porter une source of truth simple pour le flux PaaS local

---

# CLI locale PaaS

Commandes principales :

    bash infra/scripts/paas/paas.sh create   <app-name> [--profile nginx] [--image <image>] [--port <port>] [--host <host>]
    bash infra/scripts/paas/paas.sh ps       [kubeconfig-path]
    bash infra/scripts/paas/paas.sh validate <app-contract.yaml>
    bash infra/scripts/paas/paas.sh render   <app-contract.yaml> [output-dir]
    bash infra/scripts/paas/paas.sh deploy   <app-contract.yaml> [kubeconfig-path]
    bash infra/scripts/paas/paas.sh status   <app-contract.yaml> [kubeconfig-path]
    bash infra/scripts/paas/paas.sh logs     <app-contract.yaml> [kubeconfig-path] [--follow] [--previous]
    bash infra/scripts/paas/paas.sh restart  <app-contract.yaml> [kubeconfig-path]
    bash infra/scripts/paas/paas.sh info     <app-contract.yaml> [kubeconfig-path]
    bash infra/scripts/paas/paas.sh rm       <app-contract.yaml> [kubeconfig-path] [--purge]
    bash infra/scripts/paas/paas.sh pod      <app-contract.yaml> [kubeconfig-path]
    bash infra/scripts/paas/paas.sh exec     <app-contract.yaml> [kubeconfig-path] [-- <cmd...>]
    bash infra/scripts/paas/paas.sh describe <app-contract.yaml> [kubeconfig-path]
    bash infra/scripts/paas/paas.sh events   <app-contract.yaml> [kubeconfig-path]

## Sorties structurées (`--output json`)

Toutes les commandes non-interactives acceptent `--output json` :

- `ps`
- `info`
- `validate`
- `render`
- `status`
- `events`
- `doctor`
- `diff`
- `deploy`
- `rm`
- `restart`
- `refresh`
- `create`
- `build`
- `logs` (non-follow uniquement)
- `pod`
- `describe`
- `url`

Exemples :

    bash infra/scripts/paas/paas.sh ps --output json
    bash infra/scripts/paas/paas.sh info infra/platform-contract/examples/project-pilot.app.yaml --output json
    bash infra/scripts/paas/paas.sh status infra/platform-contract/examples/project-pilot.app.yaml --output json

Contrats JSON attendus :

- `ps` → `{ "items": [...], "warnings": [...], "source": "cluster" }`
- `info` → métadonnées contrat + `status`, `warnings`, `live`
- `validate` → `{ "valid": true|false, "errors": [...] }`
- `render` → `{ "outputDir": "...", "files": [...] }`
- `status` → `{ "name": "...", "deployments": [...], "pods": [...], "services": [...], "ingresses": [...], "pvcs": [...], "warnings": [...], "status": "running|pending|error|unknown" }`
- `events` → `{ "name": "...", "events": [...], "warnings": [...] }`
- `doctor` → `{ "overallStatus": "ok|warn|error", "steps": [...] }`
- `diff` → `{ "hasChanges": true|false, "diff": "...", "warnings": [...] }`
- `deploy` → `{ "name": "...", "namespace": "...", "success": true|false, "output": "..." }`
- `rm` → `{ "name": "...", "namespace": "...", "success": true|false, "output": "...", "purged": true|false }`
- `restart` → `{ "name": "...", "namespace": "...", "success": true|false, "output": "..." }`
- `refresh` → `{ "name": "...", "namespace": "...", "success": true|false, "output": "..." }`
- `create` → `{ "name": "...", "contractPath": "...", "profile": "...", "source": "..." }`
- `build` → `{ "name": "...", "namespace": "...", "success": true|false, "output": "...", "image": "..." }`
- `logs` → `{ "name": "...", "namespace": "...", "pod": "...", "container": "...", "lines": [...] }`
- `pod` → `{ "name": "...", "namespace": "...", "pod": "..." }`
- `describe` → `{ "name": "...", "namespace": "...", "pod": "...", "description": "..." }`
- `url` → `{ "name": "...", "url": "..." }`

## Codes de sortie CLI

- `0` = succès
- `1` = erreur bloquante
- `2` = avertissement / mode partiel (par exemple kubeconfig absent ou cluster non joignable, mais sortie JSON quand même disponible)

Sémantique de `logs` :
- `logs --previous` demande les logs du conteneur précédent du pod sélectionné; si aucun conteneur précédent n existe, la CLI retourne une erreur explicite

Sémantique de `rm` :
- `pod`, `exec` et `describe` privilégient un pod Ready quand plusieurs pods existent
- supprime les ressources Kubernetes du contrat
- supprime le bundle rendu local dans `.paas/rendered/<app-name>`
- conserve le contrat YAML par défaut
- `--purge` supprime aussi le fichier de contrat YAML

---

# Champs principaux

## Identité

- `name`
- `namespace`
- `image`
- `replicas`
- `scope` (`project` par défaut, `shared` possible)
- `partOf` (optionnel)

## Container

- `containerName` (optionnel)
- `command` (optionnel)
- `args` (optionnel)
- `imagePullSecretName` (optionnel)

## Déploiement

- `deploymentStrategy` (optionnel)

Exemple :

    deploymentStrategy:
      type: Recreate

---

# Ports container

Deux modèles possibles.

### simple

    port: 3000

### avancé

    ports:
      - name: http
        containerPort: 3000

---

# Services nécessaires

Une application déclare les services dont elle a besoin, avec les noms que son code attend :

    requires:
      - service: postgres
        variables:
          DB_HOST: host
          DB_PASSWORD: password
          PGSSLMODE: custom

| Service | Valeurs |
|---|---|
| `postgres` | `url`, `host`, `port`, `database`, `user`, `password` |
| `redis`, `nats` | `url`, `host`, `port` |
| `s3` | `endpoint`, `region`, `bucket`, `accessKey`, `secretKey` |
| `keycloak` | `url`, `realm`, `issuer`, `clientId`, `clientSecret` |

- `custom` désigne une valeur que la plateforme ne connaît pas : elle s’écrit dans `env`.
- Sans `variables`, l’application reçoit les noms habituels, comme `DATABASE_URL`.
- Le déploiement est refusé si le projet n’a pas le service, ou si une valeur manque.
- Une variable vide qui ressemble à un réglage, comme `PGHOST`, ne donne qu’un avertissement.
- `attachedServices` reste accepté : il donne toujours les noms habituels.

Voir [ADR-0017](../../docs/architecture/ADR-0017-service-requirements.md).

---

# Mesures de l’application

Une application peut publier ses propres mesures, au format Prometheus. Le dashboard en trace les courbes dans
« Observabilité », et un e-mail prévient quand un seuil est dépassé :

    metrics:
      port: 9100            # port du conteneur ; celui de l’application par défaut
      path: /metrics        # par défaut
      charts:               # 12 au plus
        - title: Requêtes
          metric: http_requests_total
          show: rate        # par seconde, pour un compteur ; ou value (par défaut), ou p95
          by: status        # une courbe par valeur de ce label
        - title: Temps de réponse
          metric: http_request_duration_seconds   # histogramme, sans _bucket
          show: p95
          unit: s
          alert: {above: 0.5, for: 10m}

- Seules les mesures déclarées sont gardées, 15 jours au plus. Au-delà de 1000 valeurs par instance, tout est refusé.
- Les instances de l’application sont additionnées.
- Avec une adresse publique, choisir un `port` à part : sinon, les mesures sont aussi lisibles depuis Internet.
- Chaque application avec `metrics` compte un Service de plus dans le quota du projet.
- Les courbes arrivent environ deux minutes après le déploiement.

Voir [ADR-0020](../../docs/architecture/ADR-0020-app-metrics.md).

---

# Variables d’environnement

    env:
      - name: DATABASE_URL
        value: postgres://...

ou

    env:
      - name: PASSWORD
        valueFrom:
          secretKeyRef:
            name: my-secret
            key: password

## ConfigMap direct

    configMapName: app-config
    configMapData:
      NODE_ENV: "production"
      PORT: "3000"

---

# Probes

## HTTP

    readinessProbe:
      httpGet:
        path: /health
        port: http

## TCP

    readinessProbe:
      tcpSocket:
        port: redis

Même structure pour `livenessProbe`.

---

# Construire l'image depuis Git

```yaml
image: "<will-be-set-by-build>"
source:
  type: git
  repo: https://github.com/acme/shop.git   # https uniquement, sans identifiants
  ref: main                                # branche, étiquette ou commit complet
  context: services/api                    # dossier du dépôt, "." par défaut
  dockerfile: Dockerfile                   # relatif au context
  registry: ghcr.io/acme                   # l'image devient ghcr.io/acme/<name>
  timeoutMinutes: 20                       # 1 à 60
```

La construction tourne dans `platform-builds`, jamais dans le projet. Le `Dockerfile` ne voit aucun jeton. Le contrat
reçoit l'image avec son empreinte.

Une image de base privée est téléchargée avant, par une étape qui n'exécute rien du projet. Elle doit être fixée par
son empreinte, sinon la construction échoue avec `UNAUTHORIZED` :

```dockerfile
FROM ghcr.io/acme/base@sha256:…
```

Le jeton de lecture est commun à la plateforme : un projet peut utiliser toute image privée que ce jeton peut lire.

## Déploiement automatique

Les paramètres d'une application, dans le dashboard, ouvrent une adresse `/api/hooks/apps/<name>` et donnent son secret,
affiché une seule fois. Chaque adresse n'agit que sur son application :

- **`source.type: git`** : un push GitHub sur `source.ref` construit puis déploie. Les autres pushs sont ignorés.
- **sinon** : une CI annonce une image du même dépôt, fixée par son empreinte. Le dashboard affiche la commande.

Une signature fausse, un appel déjà reçu ou trop ancien (5 minutes, ou 3 jours pour un push) est refusé. Une réponse
`202` signifie que le déploiement est en file d'attente, pas qu'il a réussi : voir la page « Opérations ».

# Resources

## Container resources

    resources:
      requests:
        cpu: "100m"
        memory: "128Mi"
      limits:
        cpu: "500m"
        memory: "512Mi"

## ResourceQuota namespace

Optional. It applies to every app of the namespace, so prefer `quotas` in the project contract.

    resourceQuota:
      requests.cpu: "2"
      requests.memory: 4Gi
      limits.cpu: "4"
      limits.memory: 8Gi
      pods: "20"
      services: "10"
      persistentvolumeclaims: "5"

## LimitRange namespace

Optional. It applies to every app of the namespace, so prefer `limits` in the project contract.

    limitRange:
      defaultRequest:
        cpu: "100m"
        memory: "128Mi"
      default:
        cpu: "500m"
        memory: "512Mi"

---

# Accès réseau

Une application d'un projet ne peut joindre que le DNS et les services du projet. Le reste se demande :

    dependsOn:            # applications du même projet, à l'adresse http://<nom>:<port>
      - api
    internetAccess: true  # HTTPS vers Internet, jamais vers le cluster ni un réseau privé

Pour retirer un accès, écrire `dependsOn: []` ou `internetAccess: false` : effacer la ligne ne supprime pas la règle
déjà présente dans le cluster.

---

# Volumes

## PVC mounts

    pvcMounts:
      - name: data
        claimName: app-data
        size: 2Gi
        accessModes:
          - ReadWriteOnce
        mountPath: /data

Les volumes des applications d'un projet sont sauvegardés toutes les 6 heures (`docs/data/BACKUP-POLICY.md`).
Ajouter `backup: false` à ceux qui peuvent être perdus, comme un cache.

Le bundle généré produit un fichier PVC par claim :
- `pvc-data.yaml`
- `pvc-uploads.yaml`
- etc.

## ConfigMap mounts

    configMapMounts:
      - name: config
        configMapName: app-config
        mountPath: /etc/app

avec items optionnels :

    configMapMounts:
      - name: redis-config
        configMapName: redis-config
        mountPath: /etc/redis
        items:
          - key: redis.conf
            path: redis.conf

---

# ServiceAccount

    serviceAccountName: my-app
    serviceAccount:
      automountServiceAccountToken: false

---

# Service

Deux modes possibles.

## simple

    service:
      port: 3000

## multi-ports

    service:
      ports:
        - name: http
          port: 3000
          targetPort: http

---

# Ingress

    ingress:
      host: my-app.dev.local
      className: traefik
      middleware: ghost-gateway-ghost-zerotrust-chain@kubernetescrd

Règles vérifiées par les validateurs :

- `host` est un nom complet en minuscules, sans joker ;
- les noms de la plateforme et leurs sous-domaines sont réservés (`auth.dev.local`, `dashboard.dev.local`, etc. en dev ; le domaine vient de `PAAS_DOMAIN`, voir `RESERVED_HOSTS` dans `infra/scripts/platform/contract_guardrails.py`) ;
- à la création depuis le dashboard ou l'API, `host` ne doit pas être déjà utilisé par une autre application.

---

# Sécurité des pods

Chaque namespace généré porte `pod-security.kubernetes.io/enforce: baseline` : Kubernetes y refuse les pods privilégiés, `hostPath`, `hostNetwork` et `hostPort`. Seul `platform-observability` reste en `privileged`, car Alloy lit les logs des nœuds.

---

# Bundle généré

Selon le contrat, le renderer peut produire :

- `namespace.yaml`
- `resourcequota.yaml`
- `limitrange.yaml`
- `networkpolicy-deny-all.yaml`
- `networkpolicy-allow-dns.yaml`
- `networkpolicy-allow-from-traefik.yaml`
- `configmap.yaml`
- `serviceaccount.yaml`
- `deployment.yaml`
- `service.yaml`
- `ingress.yaml`
- `pvc-*.yaml`
- `kustomization.yaml`

---

# Exemples

Voir :

    infra/platform-contract/examples/

- `project-pilot.app.yaml`
- `ghost-registry.app.yaml`
- `ghost-deployments.app.yaml`
- `redis.app.yaml`

## Security guardrails

Both validators apply the rules in `infra/scripts/platform/contract_guardrails.py`:

- Workloads must target a `project-<name>` namespace. First-party platform contracts are listed by name in that file.
- `extraVolumes` accepts only `configMap`, `emptyDir`, `persistentVolumeClaim` and `secret`.
- Project contracts cannot set namespace labels reserved by Kubernetes or the platform.
- Inline apps and `ref` apps follow the same rules. A `ref` must stay inside the repository.
