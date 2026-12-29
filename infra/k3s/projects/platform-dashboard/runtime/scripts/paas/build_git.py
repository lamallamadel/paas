#!/usr/bin/env python3
"""Build the image of an app in the cluster, from its Git repository.

Usage: build_git.py <contract.app.yaml>

Prints "build succeeded: <image@digest>" and writes that image in the contract.
The cluster comes from KUBECONFIG. The credentials stay in the namespace of the builds.
"""
import json
import subprocess
import sys
import time
from pathlib import Path

import yaml

SCRIPTS = Path(__file__).resolve().parents[1]
POLL_SECONDS = 3


def kubectl(*args, check=True, stdin=None):
    result = subprocess.run(["kubectl", *args], input=stdin, capture_output=True, text=True)
    if check and result.returncode:
        raise SystemExit(f"ERROR: {result.stderr.strip() or 'kubectl failed'}")
    return result.stdout


def finished(job):
    """The last condition of a finished Job, or None while it runs."""
    for condition in (job.get("status") or {}).get("conditions") or []:
        if condition.get("type") in ("Complete", "Failed") and condition.get("status") == "True":
            return condition
    return None


def wait(namespace, name, seconds):
    """The build goes on while the API restarts, so a failed read is only tried again."""
    give_up = time.monotonic() + seconds
    while time.monotonic() < give_up:
        raw = kubectl("-n", namespace, "get", f"job/{name}", "-o", "json", check=False)
        condition = finished(json.loads(raw)) if raw.strip() else None
        if condition:
            return condition
        time.sleep(POLL_SECONDS)
    raise SystemExit("ERROR: the cluster never reported the end of the build")


def steps(namespace, name):
    pods = json.loads(kubectl("-n", namespace, "get", "pods", "-l", f"job-name={name}", "-o", "json"))["items"]
    status = pods[-1]["status"] if pods else {}
    return {s["name"]: (s.get("state") or {}).get("terminated") or {}
            for s in (status.get("initContainerStatuses") or []) + (status.get("containerStatuses") or [])}


def explain(namespace, name, condition, minutes):
    if condition.get("reason") == "DeadlineExceeded":
        return f"the build took more than {minutes} minutes (source.timeoutMinutes)"
    for step, state in steps(namespace, name).items():
        if state.get("exitCode"):
            print(kubectl("-n", namespace, "logs", f"job/{name}", "-c", step, "--tail=120", check=False))
            detail = " (out of memory)" if state.get("reason") == "OOMKilled" else ""
            return f"build failed at step: {step}{detail}"
    return "the build failed"


def main():
    contract = Path(sys.argv[1])
    app = yaml.safe_load(contract.read_text(encoding="utf-8"))
    source = app["source"]
    minutes = source.get("timeoutMinutes", 20)
    image = f"{source['registry']}/{app['name']}:{time.strftime('%Y%m%d-%H%M%S', time.gmtime())}"

    rendered = subprocess.run([sys.executable, str(SCRIPTS / "platform/render-build-job.py"), str(contract),
                               "--image", image, "--id", str(int(time.time()))], capture_output=True, text=True)
    if rendered.returncode:
        raise SystemExit(f"ERROR: the contract cannot be built\n{rendered.stderr.strip()}")
    metadata = yaml.safe_load(rendered.stdout)["metadata"]
    namespace, name = metadata["namespace"], metadata["name"]

    print(f"== building {app['name']} from {source['repo']} ({source.get('ref', 'main')}), {minutes} minutes at most ==")
    kubectl("apply", "-f", "-", stdin=rendered.stdout)

    # The Job stops by itself. This limit only matters if the cluster no longer updates it.
    condition = wait(namespace, name, 60 * minutes + 60)
    if condition["type"] == "Failed":
        raise SystemExit(f"ERROR: {explain(namespace, name, condition, minutes)}")

    built = (steps(namespace, name).get("push", {}).get("message") or "").strip() or image
    print(f"build succeeded: {built}")
    subprocess.run([sys.executable, str(SCRIPTS / "paas/update_contract_image.py"), str(contract), built], check=True)


if __name__ == "__main__":
    main()
