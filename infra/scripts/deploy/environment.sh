# Sourced by the scripts that change a cluster, from the repository root.
# PAAS_ENV names the environment and must match the name stored in the cluster,
# so that dev values never reach staging, nor the reverse.

require_environment() {
  local kubeconfig="$1" file actual
  : "${PAAS_ENV:?No environment selected, set PAAS_ENV to dev or staging}"
  file="infra/environments/${PAAS_ENV}.yaml"
  if [[ ! "$PAAS_ENV" =~ ^[a-z]+$ || ! -f "$file" ]]; then
    echo "ERROR: unknown environment PAAS_ENV=$PAAS_ENV" >&2
    return 1
  fi
  actual="$(KUBECONFIG="$kubeconfig" kubectl -n kube-system get configmap paas-environment \
    --ignore-not-found -o 'jsonpath={.data.name}')" || return 1
  if [[ "$actual" != "$PAAS_ENV" ]]; then
    echo "ERROR: PAAS_ENV is $PAAS_ENV, but this cluster is ${actual:-not marked with an environment}." >&2
    [[ -n "$actual" ]] || echo "If it really is $PAAS_ENV: kubectl -n kube-system create configmap paas-environment --from-literal=name=$PAAS_ENV" >&2
    return 1
  fi
  PAAS_DOMAIN="$(environment_value domain)" || return 1
  PAAS_S3_ENDPOINT="$(environment_value s3Endpoint)" || return 1
  PAAS_S3_REGION="$(environment_value s3Region)" || return 1
  PAAS_TLS_ISSUER="$(environment_value tlsIssuer)" || return 1
  export PAAS_ENV PAAS_DOMAIN PAAS_S3_ENDPOINT PAAS_S3_REGION PAAS_TLS_ISSUER
}

environment_value() {
  python3 -c 'import sys, yaml; print(yaml.safe_load(open(sys.argv[1]))[sys.argv[2]])' \
    "infra/environments/${PAAS_ENV}.yaml" "$1"
}

# Reads a secret of this environment. Infisical would answer with dev by default, and says
# nothing when the secret does not exist.
read_secret() {
  local value
  value="$(infisical secrets get "$1" --env "$PAAS_ENV" --plain --silent < /dev/null | tail -n 1)" || return 1
  [[ -n "$value" ]] || { echo "ERROR: $1 not found in Infisical, environment $PAAS_ENV" >&2; return 1; }
  printf '%s\n' "$value"
}

# Directory to apply for a project. Only dev may use the base manifests directly.
environment_project_dir() {
  if [[ -d "infra/k3s/environments/${PAAS_ENV}/$1" ]]; then
    echo "infra/k3s/environments/${PAAS_ENV}/$1"
  elif [[ "$PAAS_ENV" == dev ]]; then
    echo "infra/k3s/projects/$1"
  else
    echo "ERROR: project $1 is not described for $PAAS_ENV" >&2
    return 1
  fi
}

environment_projects() {
  local root="infra/k3s/environments/${PAAS_ENV}"
  [[ "$PAAS_ENV" == dev ]] && root="infra/k3s/projects"
  find "$root" -mindepth 2 -maxdepth 2 -type f -name kustomization.yaml -printf '%h\n' | sort | xargs -r -n1 basename
}
