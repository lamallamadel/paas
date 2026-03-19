# Cloud Agents Starter Skill (minimal)

## Quand utiliser ce skill
Utiliser ce skill en premier quand un agent Cloud doit:
- se connecter rapidement au cluster dev;
- appliquer/redémarrer un projet;
- lancer les smoke tests utiles;
- mocker une config runtime (style feature flag) sans modifier durablement le repo.

## Day-1 checklist (accès + login)
1) Outils locaux minimaux:
   - `bash`, `python3`, `kubectl`, `terraform`, `ssh`, `scp`
   - dépendances Python CI: `pyyaml`, `jsonschema`

2) Login cluster (SSH + kubeconfig):
   - créer l’inventaire local (non versionné) depuis l’exemple:
       cp infra/bootstrap/dev-inventory.env.example infra/bootstrap/dev-inventory.env
   - renseigner `CONTROL_PLANE_IP`, `WORKER_1_IP`, `WORKER_2_IP`, `K3S_TOKEN`
   - vérifier SSH:
       bash infra/scripts/bootstrap/check-dev-connectivity.sh
   - récupérer le kubeconfig:
       bash infra/scripts/bootstrap/fetch-kubeconfig-dev.sh
   - exporter kubeconfig pour la session:
       export KUBECONFIG="$PWD/.kube/paas-dev-k3s.yaml"
   - sanity check:
       kubectl get nodes -o wide

3) Login secrets (si sync Infisical):
   - authentifier le CLI:
       infisical login
   - tester un secret:
       infisical secrets get PLATFORM_POSTGRES_PASSWORD --plain

4) Login registry (si image privée GHCR requise):
   - créer `ghcr-pull-secret` (voir `docs/operations/SECRETS-PROVISIONING-DEV.md`).

## Zone `docs/` et `.github/workflows` (validation repo sans cluster)
Workflow rapide quand on modifie docs/scripts/contrats:
1) Installer dépendances Python:
    python3 -m pip install --upgrade pip pyyaml jsonschema
2) Lancer checks ciblés:
    bash infra/scripts/ci/check-forbidden-tracked-files.sh
    python3 infra/scripts/ci/check-yaml.py
    bash infra/scripts/ci/check-app-contracts.sh
    python3 infra/scripts/ci/check-projects-structure.py
    python3 infra/scripts/ci/check-secret-governance.py
    bash infra/scripts/ci/check-kustomize-builds.sh

## Zone `infra/terraform` (socle Hetzner dev)
Workflow:
1) Export token:
    export TF_VAR_hcloud_token="..."
2) Vérifier Terraform dev:
    terraform -chdir=infra/terraform/environments/dev fmt -check -recursive
    terraform -chdir=infra/terraform/environments/dev init -backend=false
    HCLOUD_TOKEN=dummy-for-validate terraform -chdir=infra/terraform/environments/dev validate
3) Préparer un plan:
    terraform -chdir=infra/terraform/environments/dev plan -var-file=terraform.tfvars.example

Test attendu:
- pas d’erreur `fmt/init/validate`;
- `plan` exécutable avec variables d’exemple (ou vars réelles hors repo).

## Zone `infra/scripts/bootstrap` (bootstrap/réconciliation cluster)
Workflow:
1) Vérifier connectivité:
    bash infra/scripts/bootstrap/check-dev-connectivity.sh
2) Installer/réconcilier K3s:
    bash infra/scripts/bootstrap/install-k3s-dev.sh
3) Re-fetch kubeconfig:
    bash infra/scripts/bootstrap/fetch-kubeconfig-dev.sh
4) Valider:
    KUBECONFIG=$PWD/.kube/paas-dev-k3s.yaml kubectl get nodes -o wide

Test attendu:
- les 3 nodes visibles;
- pas d’erreur SSH/K3S token.

## Zone `infra/scripts/secrets` (provisioning secrets runtime)
Deux modes.

### A) Provisioning manuel (simple et explicite)
Appliquer les `kubectl create secret ... --dry-run=client -o yaml | kubectl apply -f -` documentés dans:
- `docs/operations/SECRETS-PROVISIONING-DEV.md`

Validation:
    kubectl get secret -n platform-shared
    kubectl get secret -n project-ghost-registry
    kubectl get secret -n project-ghost-deployments

### B) Provisioning depuis Infisical (catalog)
1) Login:
    infisical login
2) Sync complet:
    bash infra/scripts/secrets/sync-all-from-catalog.sh

Validation:
    kubectl get secret -n ghost-gateway ghost-gateway-auth-secret

## Zone `infra/k3s/projects` (démarrer/mettre à jour les apps)
### Workflow standard (générique)
1) Appliquer un projet:
    bash infra/scripts/deploy/apply-project.sh <project-name>
2) Valider un projet:
    bash infra/scripts/deploy/validate-project.sh <project-name>
3) Tout appliquer/valider:
    bash infra/scripts/deploy/apply-all-projects.sh
    bash infra/scripts/deploy/validate-all-projects.sh
4) Flux unifié:
    bash infra/scripts/deploy/reconcile-dev.sh

### Workflows de test par projet
- `platform-shared`:
    bash infra/scripts/deploy/validate-project.sh platform-shared
    bash infra/scripts/smoke/platform-shared.sh
- `platform-observability`:
    bash infra/scripts/deploy/validate-project.sh platform-observability
    bash infra/scripts/ci/check-platform-observability-prometheus.sh
    bash infra/scripts/ci/check-platform-observability-grafana.sh
    bash infra/scripts/ci/check-platform-observability-loki.sh
- `project-pilot`:
    bash infra/scripts/deploy/validate-project.sh project-pilot
- `project-ghost-registry`:
    bash infra/scripts/deploy/validate-project.sh project-ghost-registry
    bash infra/scripts/ci/check-ghost-registry-api.sh
    bash infra/scripts/deploy/run-ghost-registry-seed.sh
- `project-ghost-deployments`:
    bash infra/scripts/deploy/validate-project.sh project-ghost-deployments
    bash infra/scripts/ci/check-ghost-deployments-api.sh
- `ghost-gateway`:
    bash infra/scripts/deploy/validate-project.sh ghost-gateway
    kubectl -n ghost-gateway get middleware

## Zone `infra/scripts/paas` (flux contract-driven local)
Workflow minimal:
1) Créer un contrat:
    bash infra/scripts/paas/paas.sh create my-app --profile nginx --host my-app.dev.local
2) Valider le contrat:
    bash infra/scripts/paas/paas.sh validate infra/platform-contract/examples/my-app.app.yaml
3) Déployer:
    bash infra/scripts/paas/paas.sh deploy infra/platform-contract/examples/my-app.app.yaml
4) Contrôler:
    bash infra/scripts/paas/paas.sh info infra/platform-contract/examples/my-app.app.yaml
    bash infra/scripts/paas/paas.sh logs infra/platform-contract/examples/my-app.app.yaml --follow

## Flags et mocks (pratique agent Cloud)
Ce repo n’utilise pas un service central “feature flags”; les toggles runtime passent surtout via `ConfigMap`/`Secret` + env de pod.

### Mock rapide d’un toggle via ConfigMap
Exemple (`project-ghost-registry`, `NODE_ENV`):
    kubectl -n project-ghost-registry patch configmap ghost-registry-config --type merge -p '{"data":{"NODE_ENV":"staging"}}'
    kubectl -n project-ghost-registry rollout restart deploy/ghost-registry
    kubectl -n project-ghost-registry rollout status deploy/ghost-registry

### Override temporaire sans toucher le YAML versionné
    kubectl -n project-pilot set env deploy/pilot-app LOG_LEVEL=debug
    kubectl -n project-pilot rollout status deploy/pilot-app

### Revenir à l’état repo (annule les mocks)
    bash infra/scripts/deploy/apply-project.sh project-pilot
    bash infra/scripts/deploy/validate-project.sh project-pilot

### Tester derrière le gateway sans exposer publiquement
Pour les services Ghost, privilégier les smokes internes par `port-forward` (`check-ghost-registry-api.sh`, `check-ghost-deployments-api.sh`) quand l’ingress renvoie `401` attendu côté Zero-Trust.

## Dépannage express
- `ERROR: kubeconfig not found`: créer/récupérer `.kube/paas-dev-k3s.yaml`.
- `PyYAML is required`: installer `python3 -m pip install pyyaml`.
- ingress non résolu en DNS local: lancer `validate-project.sh` qui tente aussi le fallback via IP Traefik + header Host.

## Maintenir ce skill à jour (runbook discovery loop)
À chaque nouvelle astuce de run/test découverte:
1) ajouter la commande exacte dans la section “zone” concernée;
2) documenter le signal de succès (ex: HTTP attendu, rollout OK, ressource présente);
3) documenter au moins un symptôme d’échec + commande de diagnostic associée;
4) si la vérification devient standard, l’ajouter à un script `infra/scripts/ci/*` ou `infra/scripts/deploy/*`;
5) garder ce skill court: “copier-coller d’abord”, doctrine détaillée ensuite.
