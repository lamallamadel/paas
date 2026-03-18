# Platform App Contract (v2)

Objectif :
décrire une application via un contrat déclaratif unique, puis générer les manifests Kubernetes standards (Deployment + Service) via les renderers de la plateforme.

Le contract sert à :
- normaliser les workloads applicatifs
- éviter la duplication de manifests YAML
- centraliser validation + rendering

---

# Champs principaux

## Identité

- `name`
- `namespace`
- `image`
- `replicas`

## Container

- `containerName` (optionnel)
- `command` (optionnel)
- `args` (optionnel)

## Ports container

Deux modèles possibles :

### simple

    port: 3000

### avancé

    ports:
      - name: http
        containerPort: 3000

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

# Resources

    resources:
      requests:
        cpu: "100m"
        memory: "128Mi"
      limits:
        cpu: "500m"
        memory: "512Mi"

---

# Volumes

## PVC mounts

    pvcMounts:
      - name: data
        claimName: app-data
        mountPath: /data

## ConfigMap mounts

    configMapMounts:
      - name: config
        configMapName: app-config
        mountPath: /etc/app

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

# Exemples

Voir :

    infra/platform-contract/examples/

- ghost-registry
- project-pilot
- redis
