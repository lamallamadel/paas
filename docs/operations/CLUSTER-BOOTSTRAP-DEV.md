# Cluster Bootstrap — Dev

## Purpose
Ce document décrit le chemin reproductible minimal pour bootstrapper ou réconcilier le cluster dev K3s à partir de machines déjà provisionnées.

## Scope
Ce bootstrap couvre :
- validation de la connectivité SSH
- installation K3s server sur le control plane
- installation K3s agents sur deux workers
- récupération d’un kubeconfig local non versionné
- réconciliation d’un cluster déjà existant si son token est connu

Il ne couvre pas encore :
- HA control plane
- rotation / upgrade automatisés
- hardening avancé OS
- Cilium / custom CNI
- GitOps complet
- secrets industrialisés

## Important safety rule
Le `K3S_TOKEN` doit être fixé explicitement dans `infra/bootstrap/<cluster>.env`.

Pourquoi :
- un cluster K3s existant chiffre son bootstrap state avec ce token
- relancer K3s avec un autre token casse le redémarrage du server
- le repo ne doit pas générer automatiquement un token aléatoire si le cluster existe déjà

## Prérequis
- les VMs existent déjà
- l’opérateur a un accès SSH valide
- un fichier local `infra/bootstrap/<cluster>.env` existe
- ce fichier est dérivé de `infra/bootstrap/inventory.env.example`
- le vrai fichier local n’est pas committé dans git
- le `K3S_TOKEN` correct est connu et renseigné

## Format attendu du fichier d’inventaire

Exemple minimal (voir aussi `infra/bootstrap/inventory.env.example`) :

    SSH_USER=root
    SSH_PORT=22

    CONTROL_PLANE_IP=1.2.3.4
    WORKER_1_IP=5.6.7.8
    WORKER_2_IP=9.10.11.12

    KUBECONFIG_LOCAL_PATH=$PWD/.kube/<cluster>.yaml

    K3S_CHANNEL=stable
    K3S_TOKEN=replace-with-real-token

    # optionnel
    # K3S_VERSION=v1.34.5+k3s1

## Modes opératoires

### A. Réconciliation d’un cluster existant
À utiliser si :
- le cluster a déjà existé
- les données K3s sont déjà présentes sur le control plane
- le token historique est connu

Ordre :
1. vérifier SSH
2. vérifier / renseigner le bon `K3S_TOKEN`
3. relancer K3s server
4. récupérer le kubeconfig
5. valider les nodes

### B. Fresh install
À utiliser seulement si :
- les nœuds sont neufs
- ou l’ancien cluster a été volontairement wipe

Ordre :
1. vérifier SSH
2. renseigner un `K3S_TOKEN` fixe
3. installer K3s
4. récupérer le kubeconfig
5. valider les nodes

## Ordre d’exécution

### 1. Vérifier la connectivité SSH

    bash infra/scripts/bootstrap/check-dev-connectivity.sh infra/bootstrap/<cluster>.env

### 2. Installer ou réconcilier K3s

    bash infra/scripts/bootstrap/install-k3s-dev.sh infra/bootstrap/<cluster>.env

### 3. Récupérer le kubeconfig local

    bash infra/scripts/bootstrap/fetch-kubeconfig-dev.sh infra/bootstrap/<cluster>.env

### 4. Vérifier localement

    KUBECONFIG=$PWD/.kube/<cluster>.yaml kubectl get nodes -o wide

## Notes
- le kubeconfig généré localement reste hors git
- le token doit être stable et explicitement connu
- le script utilise le bootstrap standard `get.k3s.io`

## Next step after cluster bootstrap
Une fois le cluster accessible :
1. vérifier Traefik
2. appliquer les projets K3s
3. valider les workloads
4. documenter les dépendances encore manuelles
