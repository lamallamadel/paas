#!/usr/bin/env bash
set -euo pipefail

python3 - <<'PY'
from __future__ import annotations

import ast
from pathlib import Path

import yaml

server_path = Path("control-plane/src/paas_control_plane/server.py")
openapi_path = Path("control-plane/openapi.yaml")

server_text = server_path.read_text(encoding="utf-8")
openapi = yaml.safe_load(openapi_path.read_text(encoding="utf-8"))

if not isinstance(openapi, dict) or not isinstance(openapi.get("paths"), dict):
    raise SystemExit("invalid OpenAPI paths object")

openapi_paths = set(openapi["paths"].keys())


def literal_routes_from_server(text: str) -> set[str]:
    routes: set[str] = set()
    tree = ast.parse(text)
    for node in ast.walk(tree):
        if not isinstance(node, ast.Compare):
            continue
        operands = [node.left, *node.comparators]
        for operand in operands:
            if isinstance(operand, ast.Constant) and isinstance(operand.value, str):
                value = operand.value
                if value == "/health" or value.startswith("/v1/"):
                    routes.add(value)
    return routes


def extract_set_from_function(text: str, function_name: str) -> set[str]:
    tree = ast.parse(text)
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef) and node.name == function_name:
            values: set[str] = set()
            for sub in ast.walk(node):
                if isinstance(sub, ast.Set):
                    for elt in sub.elts:
                        if isinstance(elt, ast.Constant) and isinstance(elt.value, str):
                            values.add(elt.value)
            return values
    raise SystemExit(f"function not found: {function_name}")


server_paths = literal_routes_from_server(server_text)

# Dynamic path matchers in server.py.
server_paths.add("/v1/operations/{operationId}")
server_paths.add("/v1/operations/{operationId}/run")

for module in extract_set_from_function(server_text, "match_platform_readonly_path"):
    server_paths.add(f"/v1/platform/{module}")

app_readonly = extract_set_from_function(server_text, "match_app_readonly_path")
server_paths.add("/v1/apps")
server_paths.add("/v1/apps/{appName}")
for view in app_readonly:
    server_paths.add(f"/v1/apps/{{appName}}/{view}")

for operation in extract_set_from_function(server_text, "match_app_operation_path"):
    server_paths.add(f"/v1/apps/{{appName}}/{operation}")

for operation in extract_set_from_function(server_text, "match_project_operation_path"):
    server_paths.add(f"/v1/projects/{{projectName}}/{operation}")

server_paths.add("/v1/apps/{appName}/hook/delete")
server_paths.add("/v1/hooks/apps/{appName}")
server_paths.add("/v1/apps/{appName}/settings")
server_paths.add("/v1/apps/{appName}/secrets")
server_paths.add("/v1/apps/{appName}/secrets/delete")

project_readonly = extract_set_from_function(server_text, "match_project_readonly_path")
server_paths.add("/v1/projects")
server_paths.add("/v1/projects/{projectName}")
for view in project_readonly:
    server_paths.add(f"/v1/projects/{{projectName}}/{view}")

server_paths.add("/v1/projects/{projectName}/themes/preview")
server_paths.add("/v1/projects/{projectName}/services")
server_paths.add("/v1/projects/{projectName}/services/{serviceType}")
server_paths.add("/v1/projects/{projectName}/services/{serviceType}/attach")
server_paths.add("/v1/projects/{projectName}/services/{serviceType}/detach")
server_paths.add("/v1/projects/{projectName}/apps")
server_paths.add("/v1/projects/{projectName}/members")
server_paths.add("/v1/projects/{projectName}/members/delete")

only_server = sorted(server_paths - openapi_paths)
only_openapi = sorted(openapi_paths - server_paths)

print("=== server routes ===")
for path in sorted(server_paths):
    print(path)

print("\n=== openapi routes ===")
for path in sorted(openapi_paths):
    print(path)

print("\n=== diff ===")
if only_server:
    print("ONLY_IN_SERVER")
    for path in only_server:
        print(path)
if only_openapi:
    print("ONLY_IN_OPENAPI")
    for path in only_openapi:
        print(path)

if only_server or only_openapi:
    raise SystemExit("OpenAPI route drift detected")

print("OK OpenAPI paths match server.py routes")
PY
