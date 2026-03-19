# AGENTS.md

## Cursor Cloud specific instructions

This is an **infrastructure-as-code repository** (not application code). There is no local dev server to start. The "application" is the CI validation pipeline that validates Terraform, Kubernetes manifests, app contracts, and repo structure.

### Tools required

- **Python 3.11+** with `pyyaml` and `jsonschema`
- **Terraform** (any recent 1.x version)
- **kubectl** (provides `kubectl kustomize`)

### Running the full CI validation locally

The CI pipeline is defined in `.github/workflows/repo-validation.yml`. All checks can be run locally:

```bash
# Lint / validation checks (in order)
bash infra/scripts/ci/check-forbidden-tracked-files.sh
python3 infra/scripts/ci/check-yaml.py
bash infra/scripts/ci/check-app-contracts.sh
python3 infra/scripts/ci/check-projects-structure.py
python3 infra/scripts/ci/check-secret-governance.py
bash infra/scripts/ci/check-kustomize-builds.sh

# Shell syntax checks
bash -n infra/scripts/deploy/apply-project.sh
bash -n infra/scripts/deploy/apply-all-projects.sh
bash -n infra/scripts/deploy/validate-project.sh
bash -n infra/scripts/deploy/validate-all-projects.sh
bash -n infra/scripts/deploy/run-ghost-registry-seed.sh
bash -n infra/scripts/deploy/reconcile-dev.sh
bash -n infra/scripts/paas/paas.sh
bash -n infra/scripts/bootstrap/load-dev-inventory.sh
bash -n infra/scripts/bootstrap/check-dev-connectivity.sh
bash -n infra/scripts/bootstrap/install-k3s-dev.sh
bash -n infra/scripts/bootstrap/fetch-kubeconfig-dev.sh
bash -n infra/scripts/ci/check-forbidden-tracked-files.sh
bash -n infra/scripts/ci/check-kustomize-builds.sh
bash -n infra/scripts/ci/check-ghost-registry-api.sh

# Terraform
terraform -chdir=infra/terraform/environments/dev fmt -check -recursive
terraform -chdir=infra/terraform/environments/dev init -backend=false
HCLOUD_TOKEN=dummy-for-validate terraform -chdir=infra/terraform/environments/dev validate
```

### Non-obvious caveats

- `terraform init -backend=false` is required for local validation (no real backend configured).
- `HCLOUD_TOKEN=dummy-for-validate` must be set for `terraform validate` since the variable is required but not used during validation.
- `check-projects-structure.py` emits warnings for `platform-observability` and `platform-shared` (profile not recognized as app or gateway) — this is expected and not a failure.
- `terraform` and `kubectl` are installed to `~/bin` — ensure `$HOME/bin` is on `PATH`.
