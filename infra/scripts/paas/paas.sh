#!/usr/bin/env bash
set -euo pipefail

APP_SCHEME="http"
[[ -z "${PAAS_TLS_ISSUER:-}" ]] || APP_SCHEME="https"

ROOT_DIR="${PAAS_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)}"
cd "$ROOT_DIR"

usage() {
  cat <<'EOF'
usage:
  bash infra/scripts/paas/paas.sh create  <app-name> [--profile nginx] [--image <image>] [--port <port>] [--host <host>] [--replicas <n>] [--cpu-request <cpu>] [--cpu-limit <cpu>] [--memory-request <mem>] [--memory-limit <mem>] [--source image|git|local] [--repo <url>] [--ref <branch>] [--dockerfile <path>] [--context <path>] [--registry <prefix>] [--namespace <ns>]
  bash infra/scripts/paas/paas.sh build   <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh ps      [kubeconfig-path]
  bash infra/scripts/paas/paas.sh info    <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh rm      <app-contract.yaml> [kubeconfig-path] [--purge]
  bash infra/scripts/paas/paas.sh pod     <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh exec    <app-contract.yaml> [kubeconfig-path] [-- <cmd...>]
  bash infra/scripts/paas/paas.sh describe <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh events   <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh validate <app-contract.yaml>
  bash infra/scripts/paas/paas.sh doctor   <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh render   <app-contract.yaml> [output-dir]
  bash infra/scripts/paas/paas.sh deploy   <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh diff     <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh delete   <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh status   <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh logs     <app-contract.yaml> [kubeconfig-path] [--follow] [--previous]
  bash infra/scripts/paas/paas.sh restart  <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh refresh  <app-contract.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh url      <app-contract.yaml>
  bash infra/scripts/paas/paas.sh open     <app-contract.yaml>

project commands:
  bash infra/scripts/paas/paas.sh project create   <name> [--profile default|web|api]
  bash infra/scripts/paas/paas.sh project list     [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project info     <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project validate <project.yaml>
  bash infra/scripts/paas/paas.sh project render   <project.yaml> [output-dir]
  bash infra/scripts/paas/paas.sh project theme-render <project.yaml> [output-root]
  bash infra/scripts/paas/paas.sh project deploy   <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project status   <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project doctor   <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project diff     <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project rm       <project.yaml> [kubeconfig-path] [--purge]
  bash infra/scripts/paas/paas.sh project events   <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project keycloak-bootstrap <project.yaml> [catalog.dev.yaml]
  bash infra/scripts/paas/paas.sh project keycloak-apply <project.yaml> [catalog.dev.yaml] [kubeconfig-path]
EOF
}

need_file() {
  local f="$1"
  [[ -f "$f" ]] || { echo "ERROR: file not found: $f" >&2; exit 1; }
}

need_kubeconfig() {
  local f="$1"
  [[ -z "$f" ]] && return 0
  [[ "$f" == "/dev/null" ]] && { echo "ERROR: No cluster selected, set KUBECONFIG to its kubeconfig file" >&2; exit 1; }
  [[ -f "$f" ]] || { echo "ERROR: kubeconfig not found: $f" >&2; exit 1; }
}

maybe_auto_build() {
  local contract="$1" kubeconfig="$2" root="$3"
  eval "$(python3 - <<PY
from pathlib import Path
import yaml, shlex
doc = yaml.safe_load(Path(r'''$contract''').read_text())
source = doc.get("source") or {}
print(f"_SOURCE_TYPE={shlex.quote(source.get('type', ''))}")
print(f"_IMAGE_VAL={shlex.quote(doc.get('image', ''))}")
PY
)"
  if [[ "$_SOURCE_TYPE" == "git" || "$_SOURCE_TYPE" == "local" ]] && [[ "$_IMAGE_VAL" == "<will-be-set-by-build>" || "$_IMAGE_VAL" == "" ]]; then
    echo "== auto-build (source: $_SOURCE_TYPE) =="
    local build_script="$root/infra/scripts/paas/build.sh"
    need_file "$build_script"
    bash "$build_script" "$contract" "$kubeconfig" "$root"
    echo
  fi
}

OUTPUT_FORMAT="text"

parse_global_flags() {
  local args=()
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --output)
        OUTPUT_FORMAT="${2:-text}"
        shift 2
        ;;
      *)
        args+=("$1")
        shift
        ;;
    esac
  done
  POSITIONAL_ARGS=("${args[@]}")
}

parse_global_flags "$@"
set -- "${POSITIONAL_ARGS[@]}"

if [[ $# -lt 1 ]]; then
  usage
  exit 1
fi

CMD="$1"

VALIDATOR="infra/scripts/platform/validate-app-contract.py"
PROJECT_VALIDATOR="infra/scripts/platform/validate-project-contract.py"
BUNDLER="infra/scripts/platform/render-app-bundle.py"
PROJECT_BUNDLER="infra/scripts/platform/render-project-bundle.py"
PROJECT_THEME_RENDERER="infra/scripts/platform/render-keycloak-theme.py"
JSON_HELPER="infra/scripts/paas/paas_json.py"
DEFAULT_KUBECONFIG="${KUBECONFIG:-}"
# With an empty KUBECONFIG, kubectl would silently use the personal configuration.
if [[ -z "$DEFAULT_KUBECONFIG" && -z "${KUBERNETES_SERVICE_HOST:-}" && "${PAAS_K8S_AUTH_MODE:-}" != "incluster" ]]; then
  DEFAULT_KUBECONFIG="/dev/null"
fi

## ── project command group ──────────────────────────────────────────────
if [[ "$CMD" == "project" ]]; then
  if [[ $# -lt 2 ]]; then
    cat <<'EOF'
usage:
  bash infra/scripts/paas/paas.sh project create   <name> [--profile default|web|api]
  bash infra/scripts/paas/paas.sh project list     [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project info     <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project validate <project.yaml>
  bash infra/scripts/paas/paas.sh project render   <project.yaml> [output-dir]
  bash infra/scripts/paas/paas.sh project theme-render <project.yaml> [output-root]
  bash infra/scripts/paas/paas.sh project deploy   <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project status   <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project doctor   <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project diff     <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project rm       <project.yaml> [kubeconfig-path] [--purge]
  bash infra/scripts/paas/paas.sh project events   <project.yaml> [kubeconfig-path]
  bash infra/scripts/paas/paas.sh project keycloak-bootstrap <project.yaml> [catalog.dev.yaml]
  bash infra/scripts/paas/paas.sh project keycloak-apply <project.yaml> [catalog.dev.yaml] [kubeconfig-path]
EOF
    exit 1
  fi

  PROJECT_SUB="$2"

  # -- project list (no contract needed) --
  if [[ "$PROJECT_SUB" == "list" ]]; then
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" project_list --kubeconfig "$KUBECONFIG_PATH"
      exit $?
    fi
    need_kubeconfig "$KUBECONFIG_PATH"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl get namespaces \
      -l platform.scope \
      -o custom-columns='NAME:.metadata.name,SCOPE:.metadata.labels.platform\.scope,AGE:.metadata.creationTimestamp' \
      --no-headers | sort || true
    exit 0
  fi

  # -- project create (no contract needed) --
  if [[ "$PROJECT_SUB" == "create" ]]; then
    if [[ $# -lt 3 ]]; then
      echo "ERROR: project name required" >&2; exit 1
    fi
    NEW_PROJECT_NAME="$3"
    PROFILE="default"

    if ! [[ "$NEW_PROJECT_NAME" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]]; then
      echo "ERROR: invalid project name: $NEW_PROJECT_NAME" >&2
      exit 1
    fi

    shift 3
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --profile) PROFILE="${2:-default}"; shift 2 ;;
        *) echo "ERROR: unsupported option: $1" >&2; exit 1 ;;
      esac
    done

    TARGET_PATH="infra/platform-contract/examples/${NEW_PROJECT_NAME}.project.yaml"
    if [[ -e "$TARGET_PATH" ]]; then
      echo "ERROR: project contract already exists: $TARGET_PATH" >&2
      exit 1
    fi

    cat > "$TARGET_PATH" <<PROJEOF
name: $NEW_PROJECT_NAME
displayName: ${NEW_PROJECT_NAME^} Project
description: ""

scope: project

quotas:
  requests.cpu: "2"
  requests.memory: 4Gi
  limits.cpu: "4"
  limits.memory: 8Gi
  pods: "20"
  services: "10"
  persistentvolumeclaims: "5"

limits:
  defaultRequest:
    cpu: "100m"
    memory: "128Mi"
  default:
    cpu: "500m"
    memory: "512Mi"

networkPolicies:
  denyAll: true
  allowDns: true
  allowFromTraefik: true

telemetry:
  metrics: true
  logs: true

apps: []
PROJEOF

    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 -c "
import json
print(json.dumps({
    'name': '''$NEW_PROJECT_NAME''',
    'contractPath': '''$TARGET_PATH''',
    'profile': '''$PROFILE''',
}, indent=2))
"
    else
      echo "created: $TARGET_PATH"
    fi
    exit 0
  fi

  # -- all other project subcommands require a contract file --
  if [[ $# -lt 3 ]]; then
    echo "ERROR: project contract path required" >&2; exit 1
  fi

  PROJECT_PATH="$3"
  PROJECT_ABS="$(python3 - <<PY
from pathlib import Path
print(Path(r'''$PROJECT_PATH''').resolve())
PY
)"
  need_file "$PROJECT_ABS"

  PROJECT_NAME="$(python3 - <<PY
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$PROJECT_ABS''').read_text())
print(doc["name"])
PY
)"

  PROJECT_SCOPE="$(python3 - <<PY
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$PROJECT_ABS''').read_text())
print(doc.get("scope", "project"))
PY
)"

  if [[ "$PROJECT_SUB" == "keycloak-bootstrap" ]]; then
    CATALOG_PATH="${4:-infra/secrets/catalog.dev.yaml}"
    python3 "$JSON_HELPER" project_keycloak_bootstrap --app "$PROJECT_ABS" "$CATALOG_PATH"
    exit $?
  fi

  if [[ "$PROJECT_SUB" == "keycloak-apply" ]]; then
    CATALOG_PATH="${4:-infra/secrets/catalog.dev.yaml}"
    KUBECONFIG_PATH="${5:-$DEFAULT_KUBECONFIG}"
    python3 "$JSON_HELPER" project_keycloak_apply --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" "$CATALOG_PATH"
    exit $?
  fi


  if [[ "$PROJECT_SCOPE" == "platform" ]]; then
    PROJECT_NAMESPACE="${PROJECT_SCOPE}-${PROJECT_NAME}"
  else
    PROJECT_NAMESPACE="project-${PROJECT_NAME}"
  fi

  # Check for namespace override
  NS_OVERRIDE="$(python3 - <<PY
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$PROJECT_ABS''').read_text())
ns = doc.get("namespace") or {}
print(ns.get("name", ""))
PY
)"
  if [[ -n "$NS_OVERRIDE" ]]; then
    PROJECT_NAMESPACE="$NS_OVERRIDE"
  fi

  PROJECT_OUT_DIR="$ROOT_DIR/.paas/rendered/project-${PROJECT_NAME}"

  case "$PROJECT_SUB" in
    validate)
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        set +e
        VALIDATE_OUTPUT="$(python3 "$PROJECT_VALIDATOR" "$PROJECT_ABS" 2>&1)"
        VALIDATE_STATUS=$?
        set -e
        if [[ $VALIDATE_STATUS -eq 0 ]]; then
          printf '{"valid":true,"errors":[]}\n'
        else
          python3 -c "import json; print(json.dumps({'valid':False,'errors':'''$VALIDATE_OUTPUT'''.strip().split(chr(10))}))"
        fi
      else
        python3 "$PROJECT_VALIDATOR" "$PROJECT_ABS"
      fi
      ;;

    render)
      OUT_DIR="${4:-$PROJECT_OUT_DIR}"
      python3 "$PROJECT_VALIDATOR" "$PROJECT_ABS"
      python3 "$PROJECT_BUNDLER" "$PROJECT_ABS" "$OUT_DIR"
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 -c "
import json, os
files = sorted(os.listdir('$OUT_DIR'))
print(json.dumps({'outputDir': '$OUT_DIR', 'files': files}))
"
      else
        echo
        echo "Bundle rendered in: $OUT_DIR"
      fi
      ;;

    theme-render)
      OUT_ROOT="${4:-infra/platform-auth/generated-themes}"
      python3 "$PROJECT_VALIDATOR" "$PROJECT_ABS"
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$PROJECT_THEME_RENDERER" "$PROJECT_ABS" --output-root "$OUT_ROOT" --json
      else
        python3 "$PROJECT_THEME_RENDERER" "$PROJECT_ABS" --output-root "$OUT_ROOT"
      fi
      ;;

    deploy)
      KUBECONFIG_PATH="${4:-$DEFAULT_KUBECONFIG}"
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" project_deploy --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
        exit $?
      fi
      need_kubeconfig "$KUBECONFIG_PATH"
      OUT_DIR="$PROJECT_OUT_DIR"
      python3 "$PROJECT_VALIDATOR" "$PROJECT_ABS"
      python3 "$PROJECT_BUNDLER" "$PROJECT_ABS" "$OUT_DIR"
      KUBECONFIG="$KUBECONFIG_PATH" kubectl kustomize "$OUT_DIR" >/dev/null
      KUBECONFIG="$KUBECONFIG_PATH" python3 infra/scripts/platform/service_secrets.py "$PROJECT_ABS" "$OUT_DIR"
      KUBECONFIG="$KUBECONFIG_PATH" python3 "$ROOT_DIR/infra/scripts/platform/service_requirements.py" "$PROJECT_ABS" "$OUT_DIR"
      KUBECONFIG="$KUBECONFIG_PATH" python3 "$ROOT_DIR/infra/scripts/platform/registry_pull_secret.py" "$OUT_DIR"
      KUBECONFIG="$KUBECONFIG_PATH" kubectl apply -k "$OUT_DIR"
      ;;

    status)
      KUBECONFIG_PATH="${4:-$DEFAULT_KUBECONFIG}"
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" project_status --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
        exit $?
      fi
      need_kubeconfig "$KUBECONFIG_PATH"
      echo "project:    $PROJECT_NAME"
      echo "namespace:  $PROJECT_NAMESPACE"
      echo
      echo "== deployments =="
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$PROJECT_NAMESPACE" get deploy || true
      echo
      echo "== pods =="
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$PROJECT_NAMESPACE" get pods -o wide || true
      echo
      echo "== services =="
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$PROJECT_NAMESPACE" get svc || true
      echo
      echo "== ingresses =="
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$PROJECT_NAMESPACE" get ingress || true
      echo
      echo "== pvcs =="
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$PROJECT_NAMESPACE" get pvc || true
      ;;

    info)
      KUBECONFIG_PATH="${4:-$DEFAULT_KUBECONFIG}"
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" project_info --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
        exit $?
      fi
      echo "name:       $PROJECT_NAME"
      echo "namespace:  $PROJECT_NAMESPACE"
      echo "scope:      $PROJECT_SCOPE"
      echo "contract:   $PROJECT_ABS"
      APP_COUNT="$(python3 - <<PY
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$PROJECT_ABS''').read_text())
print(len(doc.get("apps") or []))
PY
)"
      echo "apps:       $APP_COUNT"
      ;;

    doctor)
      KUBECONFIG_PATH="${4:-$DEFAULT_KUBECONFIG}"
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" project_doctor --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
        exit $?
      fi
      echo "== project =="
      echo "name:       $PROJECT_NAME"
      echo "namespace:  $PROJECT_NAMESPACE"
      echo "contract:   $PROJECT_ABS"
      echo "rendered:   $PROJECT_OUT_DIR"
      echo
      echo "== validate =="
      python3 "$PROJECT_VALIDATOR" "$PROJECT_ABS"
      echo
      echo "== render =="
      python3 "$PROJECT_BUNDLER" "$PROJECT_ABS" "$PROJECT_OUT_DIR"
      echo
      echo "== kustomize =="
      kubectl kustomize "$PROJECT_OUT_DIR" >/dev/null
      echo "OK"
      echo
      echo "== kubeconfig =="
      if [[ -f "$KUBECONFIG_PATH" ]]; then
        echo "OK: $KUBECONFIG_PATH"
      else
        echo "WARN: kubeconfig not found: $KUBECONFIG_PATH"
        exit 0
      fi
      echo
      echo "== cluster =="
      if KUBECONFIG="$KUBECONFIG_PATH" kubectl cluster-info >/dev/null 2>&1; then
        echo "OK"
      else
        echo "WARN: cannot reach cluster"
        exit 0
      fi
      echo
      echo "== namespace =="
      KUBECONFIG="$KUBECONFIG_PATH" kubectl get namespace "$PROJECT_NAMESPACE" >/dev/null 2>&1 && echo "present" || echo "absent"
      echo
      echo "== deployments =="
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$PROJECT_NAMESPACE" get deploy || true
      echo
      echo "== pods =="
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$PROJECT_NAMESPACE" get pods -o wide || true
      ;;

    diff)
      KUBECONFIG_PATH="${4:-$DEFAULT_KUBECONFIG}"
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" project_diff --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
        exit $?
      fi
      need_kubeconfig "$KUBECONFIG_PATH"
      OUT_DIR="$PROJECT_OUT_DIR"
      python3 "$PROJECT_VALIDATOR" "$PROJECT_ABS"
      python3 "$PROJECT_BUNDLER" "$PROJECT_ABS" "$OUT_DIR"
      KUBECONFIG="$KUBECONFIG_PATH" kubectl diff -k "$OUT_DIR" || true
      ;;

    events)
      KUBECONFIG_PATH="${4:-$DEFAULT_KUBECONFIG}"
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" project_events --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
        exit $?
      fi
      need_kubeconfig "$KUBECONFIG_PATH"
      echo "project:    $PROJECT_NAME"
      echo "namespace:  $PROJECT_NAMESPACE"
      echo
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$PROJECT_NAMESPACE" get events --sort-by=.lastTimestamp || true
      ;;

    rm)
      KUBECONFIG_PATH="$DEFAULT_KUBECONFIG"
      PURGE_FLAG=""
      if [[ $# -ge 4 ]]; then
        if [[ "$4" == "--purge" ]]; then PURGE_FLAG="--purge"
        elif [[ "$4" != --* ]]; then KUBECONFIG_PATH="$4"
        fi
      fi
      if [[ $# -ge 5 && "$5" == "--purge" ]]; then PURGE_FLAG="--purge"; fi

      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" project_rm --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR" $PURGE_FLAG
        exit $?
      fi

      need_kubeconfig "$KUBECONFIG_PATH"
      echo "== delete cluster resources =="
      python3 "$PROJECT_VALIDATOR" "$PROJECT_ABS"
      python3 "$PROJECT_BUNDLER" "$PROJECT_ABS" "$PROJECT_OUT_DIR"
      KUBECONFIG="$KUBECONFIG_PATH" kubectl delete -k "$PROJECT_OUT_DIR" --ignore-not-found
      echo
      echo "== cleanup rendered bundle =="
      rm -rf "$PROJECT_OUT_DIR"
      echo "removed: $PROJECT_OUT_DIR"
      if [[ "$PURGE_FLAG" == "--purge" ]]; then
        echo
        echo "== purge contract =="
        rm -f "$PROJECT_ABS"
        echo "removed: $PROJECT_ABS"
      fi
      ;;

    service-info)
      KUBECONFIG_PATH="${5:-$DEFAULT_KUBECONFIG}"
      SVC_TYPE="${4:-}"
      if [[ -z "$SVC_TYPE" ]]; then echo "ERROR: service type required" >&2; exit 1; fi
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" service_info --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" "$SVC_TYPE"
        exit $?
      fi
      echo "Use --output json for service-info"
      ;;

    service-add)
      SVC_TYPE="${4:-}"
      SVC_MODE="${5:-}"
      KUBECONFIG_PATH="${6:-$DEFAULT_KUBECONFIG}"
      if [[ -z "$SVC_TYPE" || -z "$SVC_MODE" ]]; then echo "ERROR: service type and mode required" >&2; exit 1; fi
      shift 6 2>/dev/null || true
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" service_add --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" "$SVC_TYPE" "$SVC_MODE" "$@"
        exit $?
      fi
      echo "Use --output json for service-add"
      ;;

    service-remove)
      KUBECONFIG_PATH="${5:-$DEFAULT_KUBECONFIG}"
      SVC_TYPE="${4:-}"
      if [[ -z "$SVC_TYPE" ]]; then echo "ERROR: service type required" >&2; exit 1; fi
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" service_remove --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" "$SVC_TYPE"
        exit $?
      fi
      echo "Use --output json for service-remove"
      ;;

    service-attach)
      SVC_TYPE="${4:-}"
      APP_NAME="${5:-}"
      KUBECONFIG_PATH="${6:-$DEFAULT_KUBECONFIG}"
      if [[ -z "$SVC_TYPE" || -z "$APP_NAME" ]]; then echo "ERROR: service type and app name required" >&2; exit 1; fi
      shift 6 2>/dev/null || true
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" service_attach --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" "$SVC_TYPE" "$APP_NAME" "$@"
        exit $?
      fi
      echo "Use --output json for service-attach"
      ;;

    service-detach)
      SVC_TYPE="${4:-}"
      APP_NAME="${5:-}"
      KUBECONFIG_PATH="${6:-$DEFAULT_KUBECONFIG}"
      if [[ -z "$SVC_TYPE" || -z "$APP_NAME" ]]; then echo "ERROR: service type and app name required" >&2; exit 1; fi
      if [[ "$OUTPUT_FORMAT" == "json" ]]; then
        python3 "$JSON_HELPER" service_detach --app "$PROJECT_ABS" --kubeconfig "$KUBECONFIG_PATH" "$SVC_TYPE" "$APP_NAME"
        exit $?
      fi
      echo "Use --output json for service-detach"
      ;;

    *)
      echo "ERROR: unknown project subcommand: $PROJECT_SUB" >&2
      exit 1
      ;;
  esac
  exit 0
fi

if [[ "$CMD" == "ps" ]]; then
  KUBECONFIG_PATH="${2:-$DEFAULT_KUBECONFIG}"
  if [[ "$OUTPUT_FORMAT" == "json" ]]; then
    python3 "$JSON_HELPER" ps --kubeconfig "$KUBECONFIG_PATH"
    exit $?
  fi

  need_kubeconfig "$KUBECONFIG_PATH"

  KUBECONFIG="$KUBECONFIG_PATH" kubectl get deploy -A     -l app.kubernetes.io/managed-by=kustomize     -o custom-columns='NAMESPACE:.metadata.namespace,NAME:.metadata.name,READY:.status.readyReplicas,REPLICAS:.spec.replicas,AVAILABLE:.status.availableReplicas,IMAGE:.spec.template.spec.containers[0].image'     --no-headers | sort || true

  exit 0
fi

if [[ "$CMD" == "info" ]]; then
  if [[ $# -lt 2 ]]; then
    usage
    exit 1
  fi

  APP_PATH="$2"
  APP_ABS="$(python3 - <<PY2
from pathlib import Path
print(Path(r'''$APP_PATH''').resolve())
PY2
)"
  need_file "$APP_ABS"

  KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"

  APP_NAME="$(python3 - <<PY2
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$APP_ABS''').read_text())
print(doc["name"])
PY2
)"

  APP_NAMESPACE="$(python3 - <<PY2
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$APP_ABS''').read_text())
print(doc["namespace"])
PY2
)"

  APP_HOST="$(python3 - <<PY2
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$APP_ABS''').read_text())
print((doc.get("ingress") or {}).get("host", ""))
PY2
)"

  APP_IMAGE="$(python3 - <<PY2
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$APP_ABS''').read_text())
print(doc["image"])
PY2
)"

  APP_REPLICAS="$(python3 - <<PY2
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$APP_ABS''').read_text())
print(doc.get("replicas", 1))
PY2
)"

  APP_PORT="$(python3 - <<PY2
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$APP_ABS''').read_text())
print(doc.get("port", ""))
PY2
)"

  APP_PROFILE="default"
  if python3 - <<PY2
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$APP_ABS''').read_text())
mounts = doc.get("extraVolumeMounts", []) or []
print("yes" if any(m.get("mountPath") == "/var/cache/nginx" for m in mounts) else "no")
PY2
  then
    :
  fi >/tmp/.paas_info_profile_check 2>/dev/null

  if [[ "$(cat /tmp/.paas_info_profile_check 2>/dev/null || echo no)" == "yes" ]]; then
    APP_PROFILE="nginx"
  fi
  rm -f /tmp/.paas_info_profile_check

  if [[ "$OUTPUT_FORMAT" == "json" ]]; then
    python3 "$JSON_HELPER" info --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
    exit $?
  fi

  echo "name:       $APP_NAME"
  echo "namespace:  $APP_NAMESPACE"
  echo "image:      $APP_IMAGE"
  echo "replicas:   $APP_REPLICAS"
  echo "port:       ${APP_PORT:-<none>}"
  echo "host:       ${APP_HOST:-<none>}"
  echo "url:        $( [[ -n "$APP_HOST" ]] && echo "${APP_SCHEME}://$APP_HOST" || echo "<none>" )"
  echo "profile:    $APP_PROFILE"
  echo "contract:   $APP_ABS"

  if [[ -f "$KUBECONFIG_PATH" ]] && KUBECONFIG="$KUBECONFIG_PATH" kubectl cluster-info >/dev/null 2>&1; then
    echo
    echo "live:"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get deploy -l "app.kubernetes.io/name=$APP_NAME" || true
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pods -l "app.kubernetes.io/name=$APP_NAME" -o wide || true
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get svc -l "app.kubernetes.io/name=$APP_NAME" || true
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get ingress -l "app.kubernetes.io/name=$APP_NAME" || true
  fi

  exit 0
fi

if [[ "$CMD" == "create" ]]; then
  if [[ $# -lt 2 ]]; then
    usage
    exit 1
  fi

  NEW_APP_NAME="$2"
  PROFILE="default"
  IMAGE="nginx:1.27"
  PORT=""
  HOST=""
  REPLICAS="1"
  CPU_REQUEST="100m"
  CPU_LIMIT="500m"
  MEMORY_REQUEST="128Mi"
  MEMORY_LIMIT="512Mi"
  SOURCE_TYPE="image"
  SOURCE_REPO=""
  SOURCE_REF="main"
  SOURCE_DOCKERFILE="Dockerfile"
  SOURCE_CONTEXT="."
  SOURCE_REGISTRY="${PAAS_REGISTRY:-}"
  CUSTOM_NAMESPACE=""

  shift 2
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --profile)
        PROFILE="${2:-}"
        [[ -n "$PROFILE" ]] || { echo "ERROR: missing value for --profile" >&2; exit 1; }
        shift 2
        ;;
      --namespace)
        CUSTOM_NAMESPACE="${2:-}"
        [[ -n "$CUSTOM_NAMESPACE" ]] || { echo "ERROR: missing value for --namespace" >&2; exit 1; }
        shift 2
        ;;
      --image)
        IMAGE="${2:-}"
        [[ -n "$IMAGE" ]] || { echo "ERROR: missing value for --image" >&2; exit 1; }
        shift 2
        ;;
      --port)
        PORT="${2:-}"
        [[ -n "$PORT" ]] || { echo "ERROR: missing value for --port" >&2; exit 1; }
        shift 2
        ;;
      --host)
        HOST="${2:-}"
        [[ -n "$HOST" ]] || { echo "ERROR: missing value for --host" >&2; exit 1; }
        shift 2
        ;;
      --replicas)
        REPLICAS="${2:-}"
        [[ -n "$REPLICAS" ]] || { echo "ERROR: missing value for --replicas" >&2; exit 1; }
        shift 2
        ;;
      --cpu-request)
        CPU_REQUEST="${2:-}"
        [[ -n "$CPU_REQUEST" ]] || { echo "ERROR: missing value for --cpu-request" >&2; exit 1; }
        shift 2
        ;;
      --cpu-limit)
        CPU_LIMIT="${2:-}"
        [[ -n "$CPU_LIMIT" ]] || { echo "ERROR: missing value for --cpu-limit" >&2; exit 1; }
        shift 2
        ;;
      --memory-request)
        MEMORY_REQUEST="${2:-}"
        [[ -n "$MEMORY_REQUEST" ]] || { echo "ERROR: missing value for --memory-request" >&2; exit 1; }
        shift 2
        ;;
      --memory-limit)
        MEMORY_LIMIT="${2:-}"
        [[ -n "$MEMORY_LIMIT" ]] || { echo "ERROR: missing value for --memory-limit" >&2; exit 1; }
        shift 2
        ;;
      --source)
        SOURCE_TYPE="${2:-}"
        [[ -n "$SOURCE_TYPE" ]] || { echo "ERROR: missing value for --source" >&2; exit 1; }
        shift 2
        ;;
      --repo)
        SOURCE_REPO="${2:-}"
        [[ -n "$SOURCE_REPO" ]] || { echo "ERROR: missing value for --repo" >&2; exit 1; }
        shift 2
        ;;
      --ref)
        SOURCE_REF="${2:-}"
        [[ -n "$SOURCE_REF" ]] || { echo "ERROR: missing value for --ref" >&2; exit 1; }
        shift 2
        ;;
      --dockerfile)
        SOURCE_DOCKERFILE="${2:-}"
        [[ -n "$SOURCE_DOCKERFILE" ]] || { echo "ERROR: missing value for --dockerfile" >&2; exit 1; }
        shift 2
        ;;
      --context)
        SOURCE_CONTEXT="${2:-}"
        [[ -n "$SOURCE_CONTEXT" ]] || { echo "ERROR: missing value for --context" >&2; exit 1; }
        shift 2
        ;;
      --registry)
        SOURCE_REGISTRY="${2:-}"
        [[ -n "$SOURCE_REGISTRY" ]] || { echo "ERROR: missing value for --registry" >&2; exit 1; }
        shift 2
        ;;
      *)
        echo "ERROR: unsupported option: $1" >&2
        usage
        exit 1
        ;;
    esac
  done

  if [[ -n "$CUSTOM_NAMESPACE" ]] && ! [[ "$CUSTOM_NAMESPACE" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]]; then
    echo "ERROR: invalid namespace: $CUSTOM_NAMESPACE" >&2
    exit 1
  fi

  case "$SOURCE_TYPE" in
    image|git|local) ;;
    *)
      echo "ERROR: unsupported source type: $SOURCE_TYPE" >&2
      echo "supported types: image, git, local" >&2
      exit 1
      ;;
  esac

  if [[ "$SOURCE_TYPE" == "git" ]]; then
    if [[ -z "$SOURCE_REPO" ]]; then
      echo "ERROR: --repo is required when --source is git" >&2
      exit 1
    fi
    if [[ -z "$SOURCE_REGISTRY" ]]; then
      echo "ERROR: --registry is required when --source is git (or set PAAS_REGISTRY)" >&2
      exit 1
    fi
    IMAGE="<will-be-set-by-build>"
  fi

  if [[ "$SOURCE_TYPE" == "local" && -n "$SOURCE_REGISTRY" && -z "$IMAGE" ]]; then
    IMAGE="<will-be-set-by-build>"
  fi

  if ! [[ "$NEW_APP_NAME" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]]; then
    echo "ERROR: invalid app name: $NEW_APP_NAME" >&2
    echo "expected lowercase kubernetes-safe name (letters, digits, dashes)" >&2
    exit 1
  fi

  case "$PROFILE" in
    default|nginx) ;;
    *)
      echo "ERROR: unsupported profile: $PROFILE" >&2
      echo "supported profiles: default, nginx" >&2
      exit 1
      ;;
  esac

  if [[ -n "$PORT" ]] && ! [[ "$PORT" =~ ^[0-9]+$ ]] ; then
    echo "ERROR: invalid port: $PORT" >&2
    exit 1
  fi

  if ! [[ "$REPLICAS" =~ ^[0-9]+$ ]] ; then
    echo "ERROR: invalid replicas: $REPLICAS" >&2
    exit 1
  fi

  if [[ "$PROFILE" == "nginx" ]]; then
    [[ -n "$PORT" ]] || PORT="80"
  else
    [[ -n "$PORT" ]] || PORT="8080"
  fi

  [[ -n "$HOST" ]] || HOST="$NEW_APP_NAME.${PAAS_DOMAIN:-dev.local}"
  APP_NAMESPACE="${CUSTOM_NAMESPACE:-project-$NEW_APP_NAME}"

  TARGET_PATH="infra/platform-contract/examples/${NEW_APP_NAME}.app.yaml"

  if [[ -e "$TARGET_PATH" ]]; then
    echo "ERROR: app contract already exists: $TARGET_PATH" >&2
    exit 1
  fi

  TARGET_PATH="infra/platform-contract/examples/${NEW_APP_NAME}.app.yaml"

  if [[ -e "$TARGET_PATH" ]]; then
    echo "ERROR: app contract already exists: $TARGET_PATH" >&2
    exit 1
  fi

  # Generate robust YAML via Python
  export NEW_APP_NAME APP_NAMESPACE IMAGE REPLICAS PROFILE PORT HOST SOURCE_TYPE SOURCE_REPO SOURCE_REF SOURCE_DOCKERFILE SOURCE_CONTEXT SOURCE_REGISTRY CPU_REQUEST CPU_LIMIT MEMORY_REQUEST MEMORY_LIMIT
  python3 - <<'PY' > "$TARGET_PATH"
import os, yaml

def get_env(key, default=""):
    return os.environ.get(key, default)

app = {
    "name": get_env("NEW_APP_NAME"),
    "namespace": get_env("APP_NAMESPACE"),
    "scope": "project",
    "image": get_env("IMAGE"),
    "replicas": int(get_env("REPLICAS", "1")),
    "containerName": "app",
    "port": int(get_env("PORT")) if get_env("PORT") else 8080,
}

source_type = get_env("SOURCE_TYPE", "image")
if source_type in ["git", "local"]:
    app["source"] = {"type": source_type}
    if source_type == "git":
        app["source"].update({
            "repo": get_env("SOURCE_REPO"),
            "ref": get_env("SOURCE_REF"),
            "dockerfile": get_env("SOURCE_DOCKERFILE"),
            "context": get_env("SOURCE_CONTEXT"),
            "registry": get_env("SOURCE_REGISTRY"),
        })
    elif source_type == "local":
        if get_env("SOURCE_DOCKERFILE") and get_env("SOURCE_DOCKERFILE") != "Dockerfile":
            app["source"]["dockerfile"] = get_env("SOURCE_DOCKERFILE")
        if get_env("SOURCE_REGISTRY"):
            app["source"]["registry"] = get_env("SOURCE_REGISTRY")

app["resources"] = {
    "requests": {
        "cpu": get_env("CPU_REQUEST"),
        "memory": get_env("MEMORY_REQUEST"),
    },
    "limits": {
        "cpu": get_env("CPU_LIMIT"),
        "memory": get_env("MEMORY_LIMIT"),
    }
}

app["service"] = {"port": app["port"]}
app["healthPath"] = "/"

for probe in ["readinessProbe", "livenessProbe"]:
    app[probe] = {
        "httpGet": {
            "path": "/",
            "port": app["port"]
        }
    }

if get_env("PROFILE") == "nginx":
    app["extraVolumes"] = [
        {"name": "nginx-cache", "emptyDir": {}},
        {"name": "nginx-run", "emptyDir": {}}
    ]
    app["extraVolumeMounts"] = [
        {"name": "nginx-cache", "mountPath": "/var/cache/nginx"},
        {"name": "nginx-run", "mountPath": "/run"}
    ]

app["ingress"] = {
    "host": get_env("HOST"),
    "className": "traefik",
}

print(yaml.safe_dump(app, sort_keys=False))
PY

  if [[ "$OUTPUT_FORMAT" == "json" ]]; then
    python3 -c "
import json
print(json.dumps({
    'name': '''$NEW_APP_NAME''',
    'namespace': '''$APP_NAMESPACE''',
    'contractPath': '''$TARGET_PATH''',
    'profile': '''$PROFILE''',
    'source': '''$SOURCE_TYPE''',
}, indent=2))
"
  else
    echo "created: $TARGET_PATH"
  fi
  exit 0
fi

if [[ "$CMD" == "build" ]]; then
  if [[ $# -lt 2 ]]; then
    usage
    exit 1
  fi
  KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
  if [[ "$OUTPUT_FORMAT" == "json" ]]; then
    APP_BUILD_ABS="$(python3 - <<PYB
from pathlib import Path
print(Path(r'''$2''').resolve())
PYB
)"
    python3 "$JSON_HELPER" build --app "$APP_BUILD_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
    exit $?
  fi
  BUILD_SCRIPT="$ROOT_DIR/infra/scripts/paas/build.sh"
  need_file "$BUILD_SCRIPT"
  exec bash "$BUILD_SCRIPT" "$2" "$KUBECONFIG_PATH" "$ROOT_DIR"
fi

if [[ $# -lt 2 ]]; then
  usage
  exit 1
fi

APP_PATH="$2"
APP_ABS="$(python3 - <<PY
from pathlib import Path
print(Path(r'''$APP_PATH''').resolve())
PY
)"

need_file "$APP_ABS"

APP_NAME="$(python3 - <<PY
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$APP_ABS''').read_text())
print(doc["name"])
PY
)"

APP_NAMESPACE="$(python3 - <<PY
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$APP_ABS''').read_text())
print(doc["namespace"])
PY
)"

APP_HOST="$(python3 - <<PY
from pathlib import Path
import yaml
doc = yaml.safe_load(Path(r'''$APP_ABS''').read_text())
print((doc.get("ingress") or {}).get("host", ""))
PY
)"

APP_CONTRACT_PATH_REL="$(python3 - "$ROOT_DIR" "$APP_ABS" <<'PYREL'
from pathlib import Path
import sys

root = Path(sys.argv[1]).resolve()
app = Path(sys.argv[2]).resolve()

try:
    print(app.relative_to(root))
except Exception:
    print(app)
PYREL
)"

OUT_DIR_DEFAULT="$ROOT_DIR/.paas/rendered/$APP_NAME"

render_bundle() {
  local out_dir="$1"
  mkdir -p "$(dirname "$out_dir")"
  python3 "$VALIDATOR" "$APP_ABS"
  python3 "$BUNDLER" "$APP_ABS" "$out_dir"
}

select_app_pod() {
  local kubeconfig_path="$1"

  KUBECONFIG="$kubeconfig_path" kubectl -n "$APP_NAMESPACE" get pods \
    -l "app.kubernetes.io/name=$APP_NAME" \
    -o go-template='{{range .items}}{{.metadata.name}}|{{if .status.containerStatuses}}{{(index .status.containerStatuses 0).ready}}{{end}}{{"\n"}}{{end}}'   | while IFS='|' read -r pod ready; do
      if [[ "$ready" == "true" ]]; then
        echo "$pod"
        break
      fi
    done
}

select_any_app_pod() {
  local kubeconfig_path="$1"

  KUBECONFIG="$kubeconfig_path" kubectl -n "$APP_NAMESPACE" get pods \
    -l "app.kubernetes.io/name=$APP_NAME" \
    -o jsonpath='{.items[0].metadata.name}'
}

case "$CMD" in
  rm)
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      KUBECONFIG_PATH="$DEFAULT_KUBECONFIG"
      PURGE_FLAG=""
      if [[ $# -ge 3 ]]; then
        if [[ "$3" == "--purge" ]]; then PURGE_FLAG="--purge"
        elif [[ "$3" != --* ]]; then KUBECONFIG_PATH="$3"
        fi
      fi
      if [[ $# -ge 4 && "$4" == "--purge" ]]; then PURGE_FLAG="--purge"
      fi
      python3 "$JSON_HELPER" rm --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR" $PURGE_FLAG
      exit $?
    fi

    KUBECONFIG_PATH="$DEFAULT_KUBECONFIG"
    PURGE_FLAG=""

    if [[ $# -ge 3 ]]; then
      if [[ "$3" == "--purge" ]]; then
        PURGE_FLAG="--purge"
      elif [[ "$3" == --* ]]; then
        echo "ERROR: unsupported option: $3" >&2
        usage
        exit 1
      else
        KUBECONFIG_PATH="$3"
      fi
    fi

    if [[ $# -ge 4 ]]; then
      if [[ "$4" == "--purge" ]]; then
        PURGE_FLAG="--purge"
      else
        echo "ERROR: unsupported option: $4" >&2
        usage
        exit 1
      fi
    fi

    need_kubeconfig "$KUBECONFIG_PATH"

    echo "== delete cluster resources =="
    # Without the namespace: the other apps of the project live in it.
    rm -rf "$OUT_DIR_DEFAULT"
    python3 "$BUNDLER" "$APP_ABS" "$OUT_DIR_DEFAULT" --skip-namespace-resources
    KUBECONFIG="$KUBECONFIG_PATH" kubectl delete -k "$OUT_DIR_DEFAULT" --ignore-not-found

    echo
    echo "== cleanup rendered bundle =="
    rm -rf "$OUT_DIR_DEFAULT"
    echo "removed: $OUT_DIR_DEFAULT"

    if [[ "$PURGE_FLAG" == "--purge" ]]; then
      echo
      echo "== purge contract =="
      rm -f "$APP_ABS"
      echo "removed: $APP_CONTRACT_PATH_REL"
    fi
    ;;

  validate)
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      set +e
      VALIDATE_OUTPUT="$(python3 "$VALIDATOR" "$APP_ABS" 2>&1)"
      VALIDATE_STATUS=$?
      set -e
      if [[ $VALIDATE_STATUS -eq 0 ]]; then
        printf '{"valid":true,"errors":[]}\n'
      else
        python3 -c "import json; print(json.dumps({'valid':False,'errors':'''$VALIDATE_OUTPUT'''.strip().split(chr(10))}))"
      fi
    else
      python3 "$VALIDATOR" "$APP_ABS"
    fi
    ;;

  doctor)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"

    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" doctor --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
      exit $?
    fi

    echo "== app =="
    echo "name:       $APP_NAME"
    echo "namespace:  $APP_NAMESPACE"
    echo "host:       ${APP_HOST:-<none>}"
    echo "contract:   $APP_ABS"
    echo "rendered:   $OUT_DIR_DEFAULT"

    echo
    echo "== validate =="
    python3 "$VALIDATOR" "$APP_ABS"

    echo
    echo "== render =="
    render_bundle "$OUT_DIR_DEFAULT"

    echo
    echo "== kustomize =="
    kubectl kustomize "$OUT_DIR_DEFAULT" >/dev/null
    echo "OK"

    echo
    echo "== kubeconfig =="
    if [[ -f "$KUBECONFIG_PATH" ]]; then
      echo "OK: $KUBECONFIG_PATH"
    else
      echo "WARN: kubeconfig not found: $KUBECONFIG_PATH"
      exit 0
    fi

    echo
    echo "== cluster =="
    if KUBECONFIG="$KUBECONFIG_PATH" kubectl cluster-info >/dev/null 2>&1; then
      echo "OK"
    else
      echo "WARN: cannot reach cluster with kubeconfig: $KUBECONFIG_PATH"
      exit 0
    fi

    echo
    echo "== namespace =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl get namespace "$APP_NAMESPACE" >/dev/null 2>&1 && echo "present" || echo "absent"

    echo
    echo "== deployment =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get deploy -l "app.kubernetes.io/name=$APP_NAME" || true

    echo
    echo "== pods =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pods -l "app.kubernetes.io/name=$APP_NAME" -o wide || true

    echo
    echo "== service =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get svc -l "app.kubernetes.io/name=$APP_NAME" || true

    echo
    echo "== ingress =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get ingress -l "app.kubernetes.io/name=$APP_NAME" || true

    echo
    echo "== pvc =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pvc -l "app.kubernetes.io/name=$APP_NAME" || true
    ;;

  render)
    OUT_DIR="${3:-$OUT_DIR_DEFAULT}"
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$VALIDATOR" "$APP_ABS" >/dev/null
      python3 "$BUNDLER" "$APP_ABS" "$OUT_DIR" >/dev/null
      python3 -c "
import json, os
files = sorted(os.listdir('$OUT_DIR'))
print(json.dumps({'outputDir': '$OUT_DIR', 'files': files}))
"
    else
      render_bundle "$OUT_DIR"
      echo
      echo "Bundle rendered in: $OUT_DIR"
    fi
    ;;

  deploy)
    KUBECONFIG_PATH="${4:-$DEFAULT_KUBECONFIG}"
    # Ignore --namespace if passed to deploy
    if [[ "${3:-}" == "--namespace" ]]; then
        shift
    else
        KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    fi

    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" deploy --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
      exit $?
    fi
    need_kubeconfig "$KUBECONFIG_PATH"

    maybe_auto_build "$APP_ABS" "$KUBECONFIG_PATH" "$ROOT_DIR"

    OUT_DIR="$OUT_DIR_DEFAULT"
    render_bundle "$OUT_DIR"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl kustomize "$OUT_DIR" >/dev/null
    KUBECONFIG="$KUBECONFIG_PATH" python3 "$ROOT_DIR/infra/scripts/platform/service_requirements.py" "$APP_ABS" "$OUT_DIR"
    KUBECONFIG="$KUBECONFIG_PATH" python3 "$ROOT_DIR/infra/scripts/platform/registry_pull_secret.py" "$OUT_DIR"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl apply -k "$OUT_DIR"
    ;;

  diff)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" diff --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
      exit $?
    fi
    need_kubeconfig "$KUBECONFIG_PATH"
    OUT_DIR="$OUT_DIR_DEFAULT"
    render_bundle "$OUT_DIR"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl diff -k "$OUT_DIR" || true
    ;;

  delete)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    need_kubeconfig "$KUBECONFIG_PATH"
    OUT_DIR="$OUT_DIR_DEFAULT"
    # Without the namespace: the other apps of the project live in it.
    rm -rf "$OUT_DIR"
    python3 "$BUNDLER" "$APP_ABS" "$OUT_DIR" --skip-namespace-resources
    KUBECONFIG="$KUBECONFIG_PATH" kubectl delete -k "$OUT_DIR" --ignore-not-found
    ;;

  pod)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" pod --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH"
      exit $?
    fi
    need_kubeconfig "$KUBECONFIG_PATH"

    PODS="$(
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pods         -l "app.kubernetes.io/name=$APP_NAME"         -o jsonpath='{.items[*].metadata.name}'
    )"

    if [[ -z "$PODS" ]]; then
      echo "ERROR: no pods found for $APP_NAME in $APP_NAMESPACE" >&2
      exit 1
    fi

    # pick first pod
    for p in $PODS; do
      echo "$p"
      break
    done
    ;;

  exec)
    KUBECONFIG_PATH="$DEFAULT_KUBECONFIG"
    EXEC_CMD=()

    if [[ $# -ge 3 ]]; then
      if [[ "$3" == "--" ]]; then
        EXEC_CMD=("${@:4}")
      elif [[ "$3" == --* ]]; then
        echo "ERROR: unsupported option: $3" >&2
        usage
        exit 1
      else
        KUBECONFIG_PATH="$3"
        if [[ $# -ge 4 ]]; then
          if [[ "$4" != "--" ]]; then
            echo "ERROR: expected -- before exec command" >&2
            usage
            exit 1
          fi
          EXEC_CMD=("${@:5}")
        fi
      fi
    fi

    need_kubeconfig "$KUBECONFIG_PATH"

    POD_NAME="$(select_app_pod "$KUBECONFIG_PATH")"

    if [[ -z "$POD_NAME" ]]; then
      POD_NAME="$(select_any_app_pod "$KUBECONFIG_PATH")"
    fi

    if [[ -z "$POD_NAME" ]]; then
      echo "ERROR: no pods found for $APP_NAME in $APP_NAMESPACE" >&2
      exit 1
    fi

    POD_PHASE="$(
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pod "$POD_NAME" -o jsonpath='{.status.phase}'
    )"

    CONTAINER_NAME="$(
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pod "$POD_NAME" -o jsonpath='{.spec.containers[0].name}'
    )"

    CONTAINER_READY="$(
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pod "$POD_NAME" -o jsonpath='{.status.containerStatuses[0].ready}'
    )"

    CONTAINER_WAITING_REASON="$(
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pod "$POD_NAME" -o jsonpath='{.status.containerStatuses[0].state.waiting.reason}'
    )"

    if [[ -z "$CONTAINER_NAME" ]]; then
      echo "ERROR: no container found in pod $POD_NAME" >&2
      exit 1
    fi

    if [[ "$POD_PHASE" != "Running" ]]; then
      echo "ERROR: pod $POD_NAME is not Running (phase=$POD_PHASE)" >&2
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pod "$POD_NAME" -o wide || true
      exit 1
    fi

    if [[ "$CONTAINER_READY" != "true" ]]; then
      echo "ERROR: container $CONTAINER_NAME in pod $POD_NAME is not Ready${CONTAINER_WAITING_REASON:+ (reason=$CONTAINER_WAITING_REASON)}" >&2
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pod "$POD_NAME" -o wide || true
      exit 1
    fi

    if [[ ${#EXEC_CMD[@]} -eq 0 ]]; then
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" exec -it "$POD_NAME" -c "$CONTAINER_NAME" -- /bin/sh
    else
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" exec -it "$POD_NAME" -c "$CONTAINER_NAME" -- "${EXEC_CMD[@]}"
    fi
    ;;

  describe)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" describe --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH"
      exit $?
    fi
    need_kubeconfig "$KUBECONFIG_PATH"

    POD_NAME="$(select_app_pod "$KUBECONFIG_PATH")"

    if [[ -z "$POD_NAME" ]]; then
      POD_NAME="$(select_any_app_pod "$KUBECONFIG_PATH")"
    fi

    echo "app:        $APP_NAME"
    echo "namespace:  $APP_NAMESPACE"
    echo

    echo "== deployment =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get deploy -l "app.kubernetes.io/name=$APP_NAME" || true

    echo
    echo "== pods =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pods -l "app.kubernetes.io/name=$APP_NAME" -o wide || true

    if [[ -n "$POD_NAME" ]]; then
      echo
      echo "== describe pod: $POD_NAME =="
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" describe pod "$POD_NAME" || true
    else
      echo
      echo "== describe pod =="
      echo "no pod found"
    fi
    ;;

  events)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" events --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
      exit $?
    fi
    need_kubeconfig "$KUBECONFIG_PATH"

    echo "app:        $APP_NAME"
    echo "namespace:  $APP_NAMESPACE"
    echo

    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get events --sort-by=.lastTimestamp || true
    ;;

  status)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" status --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
      exit $?
    fi
    need_kubeconfig "$KUBECONFIG_PATH"

    echo "app:        $APP_NAME"
    echo "namespace:  $APP_NAMESPACE"
    echo "host:       ${APP_HOST:-<none>}"

    echo
    echo "== deployments =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get deploy -l "app.kubernetes.io/name=$APP_NAME" || true

    echo
    echo "== pods =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pods -l "app.kubernetes.io/name=$APP_NAME" -o wide || true

    echo
    echo "== service =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get svc -l "app.kubernetes.io/name=$APP_NAME" || true

    echo
    echo "== ingress =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get ingress -l "app.kubernetes.io/name=$APP_NAME" || true

    echo
    echo "== pvc =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pvc -l "app.kubernetes.io/name=$APP_NAME" || true
    ;;

  logs)
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      KUBECONFIG_PATH="$DEFAULT_KUBECONFIG"
      PREVIOUS_FLAG=""
      if [[ $# -ge 3 ]]; then
        if [[ "$3" != --* ]]; then KUBECONFIG_PATH="$3"; fi
      fi
      for arg in "${@:3}"; do
        if [[ "$arg" == "--previous" ]]; then PREVIOUS_FLAG="--previous"; fi
      done
      python3 "$JSON_HELPER" logs --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH" $PREVIOUS_FLAG
      exit $?
    fi

    KUBECONFIG_PATH="$DEFAULT_KUBECONFIG"
    FOLLOW_FLAG=""
    PREVIOUS_FLAG=""
    POD_NAME=""

    if [[ $# -ge 3 ]]; then
      if [[ "$3" == --* ]]; then
        :
      else
        KUBECONFIG_PATH="$3"
      fi
    fi

    for arg in "${@:3}"; do
      if [[ "$arg" == "$KUBECONFIG_PATH" ]]; then
        continue
      fi
      case "$arg" in
        --follow)
          FOLLOW_FLAG="--follow"
          ;;
        --previous)
          PREVIOUS_FLAG="--previous"
          ;;
        --*)
          echo "ERROR: unsupported option: $arg" >&2
          usage
          exit 1
          ;;
      esac
    done

    need_kubeconfig "$KUBECONFIG_PATH"

    if [[ -n "$PREVIOUS_FLAG" ]]; then
      POD_NAME="$(
        KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pods \
          -l "app.kubernetes.io/name=$APP_NAME" \
          -o 'custom-columns=NAME:.metadata.name,RESTARTS:.status.containerStatuses[0].restartCount' \
          --no-headers | awk '$2 > 0 { print $1; exit }'
      )"
    fi

    if [[ -z "$POD_NAME" ]]; then
      POD_NAME="$(select_app_pod "$KUBECONFIG_PATH")"
    fi

    if [[ -z "$POD_NAME" ]]; then
      POD_NAME="$(select_any_app_pod "$KUBECONFIG_PATH")"
    fi

    if [[ -z "$POD_NAME" ]]; then
      echo "ERROR: no pods found for $APP_NAME in $APP_NAMESPACE" >&2
      exit 1
    fi

    CONTAINER_NAME="$(
      KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pod "$POD_NAME" -o jsonpath='{.spec.containers[0].name}'
    )"

    if [[ -z "$CONTAINER_NAME" ]]; then
      echo "ERROR: no container found in pod $POD_NAME" >&2
      exit 1
    fi

    LOG_ARGS=(--tail=200)
    [[ -n "$FOLLOW_FLAG" ]] && LOG_ARGS+=(-f)
    [[ -n "$PREVIOUS_FLAG" ]] && LOG_ARGS+=(--previous)

    set +e
    LOG_OUTPUT="$(KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" logs "$POD_NAME" -c "$CONTAINER_NAME" "${LOG_ARGS[@]}" 2>&1)"
    LOG_STATUS=$?
    set -e

    if [[ $LOG_STATUS -ne 0 ]]; then
      if [[ -n "$PREVIOUS_FLAG" ]] && echo "$LOG_OUTPUT" | grep -qi "previous terminated container"; then
        echo "ERROR: no previous terminated container found for $APP_NAME (pod=$POD_NAME, container=$CONTAINER_NAME)" >&2
        exit 1
      fi
      echo "$LOG_OUTPUT" >&2
      exit $LOG_STATUS
    fi

    printf '%s\n' "$LOG_OUTPUT"
    ;;

  restart)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" restart --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH"
      exit $?
    fi
    need_kubeconfig "$KUBECONFIG_PATH"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" rollout restart deployment/"$APP_NAME"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" rollout status deployment/"$APP_NAME" --timeout=180s
    ;;

  refresh)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" refresh --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH" --root "$ROOT_DIR"
      exit $?
    fi
    need_kubeconfig "$KUBECONFIG_PATH"

    maybe_auto_build "$APP_ABS" "$KUBECONFIG_PATH" "$ROOT_DIR"

    OUT_DIR="$OUT_DIR_DEFAULT"
    render_bundle "$OUT_DIR"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl kustomize "$OUT_DIR" >/dev/null
    KUBECONFIG="$KUBECONFIG_PATH" python3 "$ROOT_DIR/infra/scripts/platform/registry_pull_secret.py" "$OUT_DIR"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl apply -k "$OUT_DIR"

    # Rollout restart + wait
    echo
    echo "==> Restarting deployment/$APP_NAME"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" rollout restart deployment/"$APP_NAME"
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" rollout status deployment/"$APP_NAME" --timeout=180s
    ;;

  metrics)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" metrics --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH"
      exit $?
    fi
    need_kubeconfig "$KUBECONFIG_PATH"
    echo "== pod resource usage =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" top pods -l "app.kubernetes.io/name=$APP_NAME" || true
    ;;

  health)
    KUBECONFIG_PATH="${3:-$DEFAULT_KUBECONFIG}"
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" health --app "$APP_ABS" --kubeconfig "$KUBECONFIG_PATH"
      exit $?
    fi
    need_kubeconfig "$KUBECONFIG_PATH"
    echo "== pod health =="
    KUBECONFIG="$KUBECONFIG_PATH" kubectl -n "$APP_NAMESPACE" get pods -l "app.kubernetes.io/name=$APP_NAME" \
      -o custom-columns='NAME:.metadata.name,READY:.status.conditions[?(@.type=="Ready")].status,PHASE:.status.phase' \
      --no-headers || true
    ;;

  url)
    if [[ "$OUTPUT_FORMAT" == "json" ]]; then
      python3 "$JSON_HELPER" url --app "$APP_ABS"
      exit $?
    fi
    if [[ -z "$APP_HOST" ]]; then
      echo "ERROR: no ingress.host defined in contract" >&2
      exit 1
    fi
    echo "${APP_SCHEME}://$APP_HOST"
    ;;

  open)
    if [[ -z "$APP_HOST" ]]; then
      echo "ERROR: no ingress.host defined in contract" >&2
      exit 1
    fi

    URL="${APP_SCHEME}://$APP_HOST"
    echo "$URL"

    if command -v xdg-open >/dev/null 2>&1; then
      xdg-open "$URL" >/dev/null 2>&1 || true
    elif command -v open >/dev/null 2>&1; then
      open "$URL" >/dev/null 2>&1 || true
    fi
    ;;

  *)
    usage
    exit 1
    ;;
esac
