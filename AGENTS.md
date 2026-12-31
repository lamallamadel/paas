# AGENTS.md

## Cursor Cloud specific instructions

This is primarily an **infrastructure-as-code repository**, but it also contains a real **Next.js UI project** in `dashboard/`.

- Treat `infra/**`, `.github/**`, and `docs/**` as the platform/IaC surface.
- Treat `dashboard/**` as application code with its own source tree, build, and UI behavior.
- For most infra-only tasks, the "application" is still the CI validation pipeline that validates Kubernetes manifests, app contracts, and repo structure.

### First principles

- Prefer **targeted validation by area** for small changes, then run the full CI validation for cross-cutting changes.
- No command guesses its cluster: pass a kubeconfig path or set `KUBECONFIG`. The personal `kubectl` configuration is never used silently.
- Do not commit local environment artifacts such as kubeconfigs, Terraform caches, or state files.
- Do not describe the dashboard as a purely future concept: there is already a committed UI codebase in `dashboard/` plus dedicated docs in `docs/dashboard/`.

### Tools required

- **Python 3.11+** with `pyyaml` and `jsonschema`
- **kubectl** (provides `kubectl kustomize`)

Install the Python dependencies before local validation:

```bash
python3 -m pip install --upgrade pip pyyaml jsonschema
```

`kubectl` is installed to `~/bin` — ensure `$HOME/bin` is on `PATH`.

### Fast path by repo area

Use the smallest useful validation set first:

- `dashboard/**`
  - This is a real UI project, not just documentation.
  - Install deps if needed: `npm --prefix dashboard install`
  - Run targeted checks: `npm --prefix dashboard run build`
  - Run lint if available in the current dependency set: `npm --prefix dashboard run lint`
  - When changing UI behavior or styling, manually test the dashboard in a browser.
  - Primary references for intent and scope:
    - `docs/dashboard/README.md`
    - `docs/dashboard/DASHBOARD-ROADMAP.md`
    - `docs/dashboard/DASHBOARD-CHECKLIST.md`
    - `docs/architecture/ADR-0002-paas-dashboard-plan.md`
- `.github/workflows/**` or `infra/k3s/**/*.yml|yaml`
  - `python3 infra/scripts/ci/check-yaml.py`
- `infra/platform-contract/**`, `infra/scripts/platform/**`, `infra/scripts/paas/paas.sh`, or app contract examples
  - `bash infra/scripts/ci/check-app-contracts.sh`
  - `bash infra/scripts/paas/paas.sh validate <contract.app.yaml>`
  - `bash infra/scripts/paas/paas.sh render <contract.app.yaml>`
- `infra/k3s/projects/<project>/**`
  - `python3 infra/scripts/ci/check-projects-structure.py`
  - `python3 infra/scripts/ci/check-secret-governance.py`
  - `bash infra/scripts/ci/check-kustomize-builds.sh`
  - If kubeconfig is available: `bash infra/scripts/deploy/validate-project.sh <project-name>`
- `infra/scripts/deploy/**`
  - `bash -n <touched-script>.sh`
  - If behavior changed: `bash infra/scripts/deploy/apply-project.sh <project-name>` then `bash infra/scripts/deploy/validate-project.sh <project-name>`
  - End-to-end dev flow: `bash infra/scripts/deploy/reconcile-dev.sh`
- `infra/scripts/bootstrap/**`
  - `bash -n <touched-script>.sh`
  - `python3 infra/scripts/ci/test_install_k3s.py` (offline)
  - Against real servers, only when asked to: `docs/operations/STAGING.md`
- `infra/terraform/**`
  - `terraform fmt -check`, then `validate` and `test` in the environment (offline). Never `apply` without being asked to.
  - `python3 infra/scripts/ci/test_host_firewall.py` (needs `nft`) when `firewall.sh.tftpl` or `network.tf` changes: both hold the same rules
- `docs/**`
  - There is **no automatic Markdown linting** in CI for docs-only changes.
  - Manually verify referenced paths, commands, and examples.
  - Run the nearest targeted check if the doc changes touch manifests, contracts, Terraform, or scripts.
  - If the docs are about the dashboard, reconcile them with the actual code under `dashboard/**` before calling work "planned" or "not implemented".

### Dashboard-specific guidance

The dashboard already exists in source control and should be treated as a current subsystem:

- App root: `dashboard/`
- Package manifest: `dashboard/package.json`
- App contract: `dashboard/app-contract.yaml`
- Main docs: `docs/dashboard/README.md`
- Roadmap/checklist/ADR:
  - `docs/dashboard/DASHBOARD-ROADMAP.md`
  - `docs/dashboard/DASHBOARD-CHECKLIST.md`
  - `docs/architecture/ADR-0002-paas-dashboard-plan.md`

When scoping dashboard work, use the source tree as ground truth first. The repository already contains code for the first four dashboard roadmap areas in source form:

- foundation/read-only pages and layout
- app detail / manifests views
- doctor/validate API surface
- create-app flow and form UI

If documentation still says `planned`, update or interpret it carefully rather than assuming the UI does not exist.

### Running the full CI validation locally

The CI pipeline is defined in `.github/workflows/repo-validation.yml`. All checks can be run locally:

```bash
python3 -m pip install --upgrade pip pyyaml jsonschema

# Lint / validation checks (in order)
bash infra/scripts/ci/check-forbidden-tracked-files.sh
python3 infra/scripts/ci/check-yaml.py
bash infra/scripts/ci/check-app-contracts.sh
python3 infra/scripts/ci/check-projects-structure.py
python3 infra/scripts/ci/check-secret-governance.py
bash infra/scripts/ci/check-kustomize-builds.sh
python3 infra/scripts/ci/test_image_tags.py
python3 infra/scripts/ci/check-image-tags.py

# Cluster and environment selection
python3 infra/scripts/ci/test_cluster_selection.py
python3 infra/scripts/ci/test_environments.py
python3 infra/scripts/ci/test_import_images.py
python3 infra/scripts/ci/test_observability.py
python3 infra/scripts/ci/test_login_security.py
python3 infra/scripts/ci/test_alerts.py   # needs Docker

# Shell syntax checks
bash -n infra/scripts/deploy/apply-project.sh
bash -n infra/scripts/deploy/apply-all-projects.sh
bash -n infra/scripts/deploy/validate-project.sh
bash -n infra/scripts/deploy/validate-all-projects.sh
bash -n infra/scripts/deploy/run-ghost-registry-seed.sh
bash -n infra/scripts/deploy/reconcile-dev.sh
bash -n infra/scripts/paas/paas.sh
bash -n infra/scripts/bootstrap/install-k3s.sh
bash -n infra/scripts/bootstrap/tunnel.sh
bash -n infra/scripts/bootstrap/install-cert-manager.sh
bash -n infra/scripts/ci/check-tls-cluster.sh
python3 infra/scripts/ci/test_tls.py
python3 infra/scripts/ci/test_install_k3s.py
terraform fmt -check -recursive infra/terraform
terraform -chdir=infra/terraform/environments/staging init -backend=false
terraform -chdir=infra/terraform/environments/staging validate
terraform -chdir=infra/terraform/environments/staging test
python3 infra/scripts/ci/test_host_firewall.py   # needs nft
bash -n infra/scripts/ci/check-forbidden-tracked-files.sh
bash -n infra/scripts/ci/check-kustomize-builds.sh
bash -n infra/scripts/ci/check-ghost-registry-api.sh
```

### Cluster workflow shortcuts

The dev cluster is local: `bash infra/scripts/dev/up.sh`. For staging, follow `docs/operations/STAGING.md`.

For project deployment and validation:

```bash
export KUBECONFIG=<path> PAAS_ENV=dev
bash infra/scripts/deploy/apply-project.sh <project-name>
bash infra/scripts/deploy/validate-project.sh <project-name>
```

For contract-driven local app workflows:

```bash
bash infra/scripts/paas/paas.sh validate <contract.app.yaml>
bash infra/scripts/paas/paas.sh render <contract.app.yaml>
bash infra/scripts/paas/paas.sh deploy <contract.app.yaml>
```

### Non-obvious caveats

- `check-projects-structure.py` emits warnings for `platform-observability` and `platform-shared` (profile not recognized as app or gateway) — this is expected and not a failure.
- `check-yaml.py` only parses YAML under `infra/k3s/**` and `.github/workflows/**`; it does **not** validate Markdown docs or arbitrary YAML outside those roots.
- `check-forbidden-tracked-files.sh` fails if tracked files include `.kube/`, `.terraform/`, `*.tfstate`, or `kubeconfig*` artifacts.
- `PAAS_ENV` (`dev` or `staging`) is mandatory for the scripts that apply manifests or secrets, and must match the `kube-system/paas-environment` ConfigMap of the cluster.
- Cluster scripts fail with "No cluster selected" when no kubeconfig is given.
- `validate-project.sh` expects ingress HTTP `401` for `project-ghost-registry` and `project-ghost-deployments`; other projects default to HTTP `200`.
- Several smoke scripts use fixed local ports and `/tmp`, so failures can come from local port conflicts rather than repo regressions.
- Some runtime smokes depend on dev secrets or credentials already being present in the cluster, so a failure may indicate environment drift rather than a bad code change.
- `K3S_TOKEN` is chosen once per cluster: K3s cannot restart, nor its state be restored, with another one.
