# DNS and Ingress — Dev

## Purpose
Ce document clarifie la différence entre :

- ingress Kubernetes correctement configuré
- résolution DNS locale depuis le poste opérateur

## Important rule
Un ingress peut être correct dans le cluster même si le host ne se résout pas encore depuis la machine locale.

Exemple :
- `ghost-registry.dev.local`
- `ghost-deployments.dev.local`
- `pilot.dev.local`

## Typical failure mode
Erreur locale :

    Name or service not known

Cela signifie généralement :
- le hostname n’existe pas dans le DNS local
- ou il n’est pas mappé dans le fichier hosts du poste opérateur

Cela ne prouve pas à lui seul que Traefik ou l’ingress Kubernetes sont cassés.

## Smoke strategy
Le repo utilise deux niveaux de smoke test :

### 1. Direct hostname access
- utile si le DNS local est déjà en place

### 2. Fallback via Traefik IP + Host header
- utile quand le DNS local n’est pas encore configuré
- permet de tester le routage HTTP ingress sans dépendre immédiatement de la résolution locale

## Optional local hosts mapping
En dev, on peut temporairement mapper les hosts vers une IP Traefik, par exemple :

    178.104.11.45 ghost-registry.dev.local
    178.104.11.45 ghost-deployments.dev.local
    178.104.11.45 pilot.dev.local

ou vers une autre IP exposée par le service Traefik.
