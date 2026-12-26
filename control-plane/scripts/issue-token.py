#!/usr/bin/env python3
"""Print a short-lived platform-admin token for operator checks.

Run it inside the control-plane pod, which already holds the signing secret.
"""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from paas_control_plane import auth  # noqa: E402

print(auth.issue_token(
    auth.derive_key(os.environ["NEXTAUTH_SECRET"]),
    sub="operator-script", name=None, roles=[auth.ADMIN_ROLE], ttl=auth.MAX_TTL_SECONDS))
