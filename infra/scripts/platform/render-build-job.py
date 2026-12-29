#!/usr/bin/env python3
"""Render the Kubernetes Job that builds the image of an app from its Git repository.

Usage: render-build-job.py <contract.app.yaml> --image <repository:tag> --id <unique id>

The instructions of a Dockerfile are code of the project, and Kaniko runs them in its
own container. Each step therefore has its own container: only "clone" gets the Git
token, only "push" gets the token that publishes, and "build" gets nothing. "bases"
downloads the base images with a token that can only read, and runs no project code.
"""
import argparse
import sys
from pathlib import Path
from urllib.parse import urlsplit

import yaml

from contract_guardrails import source_errors

NAMESPACE = "platform-builds"
GIT_SECRET = "build-git-token"
PUSH_SECRET = "registry-push"
PULL_SECRET = "registry-pull"
DEFAULT_TIMEOUT_MINUTES = 20

GIT_IMAGE = "docker.io/alpine/git:v2.56.1@sha256:6b1d697616ee661cada7b2eb3e46202087ccb6aa14cdee2b316b3cf0f2930d06"
# The maintained fork: Google archived the original project.
KANIKO_IMAGE = "ghcr.io/osscontainertools/kaniko:v1.29.4@sha256:2084151adcfcc56b8809a229d21511e799c90b13f10bc8ecc8c4e2a010367bc5"
WARMER_IMAGE = "ghcr.io/osscontainertools/kaniko:v1.29.4-warmer@sha256:5656f4d8ae8ff1a19f2d2720d5b16ff19200d84a05e109ad5d96cc724699629c"
CRANE_IMAGE = "gcr.io/go-containerregistry/crane:v0.22.1@sha256:1f968817b95790bed063f71175aa6b8ff879fa17064020415f3e18bb6e6a36e1"

# Kaniko never copies what is below /kaniko into the image.
WORK = "/kaniko/build"

# Values of the contract arrive as variables: the shell never reads them as code.
CLONE = """set -eu
git init -q "$WORK/src"
cd "$WORK/src"
git remote add origin "$REPO"
if [ -n "${GIT_TOKEN:-}" ]; then
  git config --global credential.helper '!f() { echo username=x-access-token; echo "password=$GIT_TOKEN"; }; f'
fi
git fetch -q --depth 1 origin "$REF"
git checkout -q --detach FETCH_HEAD
echo "source: $(git rev-parse HEAD)"
"""


def container(name, image, memory, **extra):
    return {
        "name": name,
        "image": image,
        "securityContext": {"allowPrivilegeEscalation": False},
        "resources": {
            "requests": {"cpu": "100m", "memory": "128Mi"},
            "limits": {"cpu": "2" if name == "build" else "500m", "memory": memory},
        },
        "volumeMounts": [{"name": "work", "mountPath": WORK}],
        **extra,
    }


def unprivileged(step):
    step["securityContext"].update(runAsNonRoot=True, runAsUser=65532, runAsGroup=65532,
                                   capabilities={"drop": ["ALL"]})
    return step


def render(app, image, build_id):
    source = app["source"]
    name = app["name"]
    env = [
        {"name": "HOME", "value": "/tmp"},
        {"name": "WORK", "value": WORK},
        {"name": "REPO", "value": source["repo"]},
        {"name": "REF", "value": source.get("ref", "main")},
        {"name": "GIT_ALLOW_PROTOCOL", "value": "https"},
        {"name": "GIT_TERMINAL_PROMPT", "value": "0"},
    ]
    # Any other host is chosen by the author of the contract and could keep the token.
    if urlsplit(source["repo"]).netloc == "github.com":
        env.append({"name": "GIT_TOKEN", "valueFrom": {
            "secretKeyRef": {"name": GIT_SECRET, "key": "token", "optional": True}}})
    clone = unprivileged(container("clone", GIT_IMAGE, "512Mi", command=["/bin/sh", "-c", CLONE], env=env))

    context, dockerfile = source.get("context", "."), source.get("dockerfile", "Dockerfile")
    cache = f"--cache-dir={WORK}/bases"
    folder = f"{WORK}/src" if context == "." else f"{WORK}/src/{context}"
    # Finds a multi-platform base image by the digest that people copy, the one of its index.
    by_index = {"name": "FF_KANIKO_CACHE_IMAGE_INDEX", "value": "true"}
    bases = unprivileged(container("bases", WARMER_IMAGE, "512Mi", args=[f"--dockerfile={folder}/{dockerfile}", cache],
                                   env=[{"name": "DOCKER_CONFIG", "value": "/registry"}, by_index]))
    bases["volumeMounts"].append({"name": "pull", "mountPath": "/registry", "readOnly": True})

    args = [f"--context=dir://{WORK}/src", f"--dockerfile={dockerfile}",
            # The base images found by "bases", by digest. The layers stay in this build.
            "--cache=true", "--cache-run-layers=false", cache, f"--cache-repo=oci:{WORK}/layers",
            "--no-push", f"--tar-path={WORK}/image.tar", f"--destination={image}", "--log-format=text"]
    if context != ".":
        args.insert(1, f"--context-sub-path={context}")
    build = container("build", KANIKO_IMAGE, "2Gi", args=args, env=[by_index])

    push = unprivileged(container(
        "push", CRANE_IMAGE, "512Mi",
        # The address with its digest becomes the result of the build.
        args=["push", f"{WORK}/image.tar", image, "--image-refs=/dev/termination-log"],
        env=[{"name": "DOCKER_CONFIG", "value": "/registry"}]))
    push["volumeMounts"].append({"name": "registry", "mountPath": "/registry", "readOnly": True})

    labels = {
        "app.kubernetes.io/name": name,
        "app.kubernetes.io/managed-by": "paas",
        "purpose": "build",
        "paas.build/namespace": app["namespace"],
    }
    return {
        "apiVersion": "batch/v1",
        "kind": "Job",
        "metadata": {"name": f"build-{name[:40].rstrip('-')}-{build_id}", "namespace": NAMESPACE, "labels": labels},
        "spec": {
            "backoffLimit": 0,
            "activeDeadlineSeconds": 60 * source.get("timeoutMinutes", DEFAULT_TIMEOUT_MINUTES),
            "ttlSecondsAfterFinished": 3600,
            "template": {
                "metadata": {"labels": labels},
                "spec": {
                    "restartPolicy": "Never",
                    "automountServiceAccountToken": False,
                    "enableServiceLinks": False,
                    "securityContext": {"fsGroup": 65532},
                    "initContainers": [clone, bases, build],
                    "containers": [push],
                    "volumes": [
                        {"name": "work", "emptyDir": {"sizeLimit": "10Gi"}},
                        {"name": "pull", "secret": {"secretName": PULL_SECRET, "optional": True}},
                        {"name": "registry", "secret": {
                            # Without it, the push fails at once instead of a pod that never starts.
                            "secretName": PUSH_SECRET, "optional": True}},
                    ],
                },
            },
        },
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("contract")
    parser.add_argument("--image", required=True)
    parser.add_argument("--id", required=True)
    args = parser.parse_args()
    app = yaml.safe_load(Path(args.contract).read_text(encoding="utf-8"))
    errors = source_errors(app)
    if errors or app["source"].get("type") != "git":
        print("\n".join(errors) or "- source.type: git is required", file=sys.stderr)
        return 1
    print(yaml.safe_dump(render(app, args.image, args.id), sort_keys=False), end="")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
