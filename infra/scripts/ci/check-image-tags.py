#!/usr/bin/env python3
"""Refuse floating image tags: see docs/conventions/IMAGE-TAG-POLICY.md."""
import re
import subprocess
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[3]
OURS = "ghcr.io/lamallamadel/"
IMMUTABLE = re.compile(r"sha-[0-9a-f]{7,40}|v?\d+\.\d+\.\d+")


def problem(image, staging):
    """Why this image is refused, or None."""
    if re.search(r"@sha256:[0-9a-f]{64}$", image):
        return None
    _, _, tag = image.rsplit("/", 1)[-1].partition(":")
    if not tag:
        return "no tag, which means latest"
    if tag == "latest":
        return "latest can change without notice"
    if staging and image.startswith(OURS) and not IMMUTABLE.fullmatch(tag):
        return "our images need sha-<commit>, vX.Y.Z or a digest here"
    if staging and not re.search(r"\d", tag):
        return "a version is needed here"
    return None


def images(node):
    """Images of the containers, and of the settings named *_IMAGE."""
    if isinstance(node, list):
        for item in node:
            yield from images(item)
    elif isinstance(node, dict):
        if str(node.get("name", "")).endswith("_IMAGE") and isinstance(node.get("value"), str):
            yield node["value"]
        for key, value in node.items():
            if isinstance(value, str) and (key == "image" or str(key).endswith("_IMAGE")):
                yield value
            else:
                yield from images(value)


def sources():
    """(name, text, staging) of everything that is deployed."""
    k3s = ROOT / "infra/k3s"
    for path in sorted([*k3s.rglob("*.yaml"), *k3s.rglob("*.yml")]):
        # runtime/ is a copy of files checked elsewhere; an overlay is checked once built.
        if not {"runtime", "environments"} & set(path.relative_to(k3s).parts):
            yield str(path.relative_to(ROOT)), path.read_text(), False
    for path in sorted((ROOT / "infra/platform-contract/staging").glob("*.yaml")):
        yield str(path.relative_to(ROOT)), path.read_text(), True
    for overlay in sorted((k3s / "environments/staging").iterdir()):
        if (overlay / "kustomization.yaml").exists():
            built = subprocess.run(["kubectl", "kustomize", str(overlay)], capture_output=True, text=True)
            if built.returncode:
                sys.exit(f"ERROR: {overlay.relative_to(ROOT)}: {built.stderr}")
            yield f"staging/{overlay.name}", built.stdout, True


def main():
    count, errors = 0, []
    for name, text, staging in sources():
        for doc in yaml.safe_load_all(text):
            for image in images(doc):
                count += 1
                reason = problem(image, staging)
                if reason:
                    errors.append(f" - {name}: {image}: {reason}")
    if errors or not count:
        print("Image tag errors:", *(errors or [" - no image found"]), sep="\n", file=sys.stderr)
        return 1
    print(f"OK: {count} image references follow the tag policy.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
