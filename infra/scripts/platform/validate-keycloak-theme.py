#!/usr/bin/env python3
"""
Security validator for Keycloak themes.

This is intentionally conservative. It validates static theme directories before
they are baked into the Keycloak image.

Default policy:
- JavaScript files are forbidden.
- FreeMarker .ftl files are forbidden unless PAAS_ALLOW_THEME_FTL=1.
- Suspicious script/event handler patterns are rejected in text files.
- Only a small allowlist of extensions is accepted.
- Binary assets are checked by lightweight magic-byte sniffing.
- theme.properties is mandatory.
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from pathlib import Path
from typing import Iterable

TEXT_EXTENSIONS = {
    ".css",
    ".properties",
    ".json",
    ".txt",
    ".md",
    ".ftl",
}

IMAGE_MIME_BY_EXTENSION = {
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".otf": "font/otf",
}

ALLOWED_EXTENSIONS = TEXT_EXTENSIONS | set(IMAGE_MIME_BY_EXTENSION)

FORBIDDEN_EXTENSIONS = {
    ".js",
    ".mjs",
    ".cjs",
    ".map",
    ".html",
    ".htm",
    ".jsp",
    ".jar",
    ".class",
    ".war",
    ".zip",
    ".tar",
    ".gz",
    ".tgz",
    ".sh",
    ".bash",
    ".py",
    ".rb",
    ".php",
    ".exe",
    ".dll",
    ".so",
    ".dylib",
}

SUSPICIOUS_TEXT_PATTERNS = [
    re.compile(r"<\s*script\b", re.IGNORECASE),
    re.compile(r"</\s*script\s*>", re.IGNORECASE),
    re.compile(r"\bjavascript\s*:", re.IGNORECASE),
    re.compile(r"\bdata\s*:\s*text/html", re.IGNORECASE),
    re.compile(r"\bon[a-z]+\s*=", re.IGNORECASE),
    re.compile(r"\beval\s*\(", re.IGNORECASE),
    re.compile(r"\bnew\s+Function\s*\(", re.IGNORECASE),
    re.compile(r"\bfetch\s*\(", re.IGNORECASE),
    re.compile(r"\bXMLHttpRequest\b", re.IGNORECASE),
    re.compile(r"<\s*iframe\b", re.IGNORECASE),
    re.compile(r"<\s*object\b", re.IGNORECASE),
    re.compile(r"<\s*embed\b", re.IGNORECASE),
]


def is_relative_to(path: Path, parent: Path) -> bool:
    try:
        path.relative_to(parent)
        return True
    except ValueError:
        return False


def sniff_mime(path: Path, data: bytes) -> str:
    suffix = path.suffix.lower()

    if suffix == ".svg":
        sample = data[:512].lstrip()
        if sample.startswith(b"<?xml") or sample.startswith(b"<svg") or b"<svg" in sample[:256]:
            return "image/svg+xml"
        return "unknown"

    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"

    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"

    if data.startswith(b"GIF87a") or data.startswith(b"GIF89a"):
        return "image/gif"

    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "image/webp"

    if data.startswith(b"\x00\x00\x01\x00") or data.startswith(b"\x00\x00\x02\x00"):
        return "image/x-icon"

    if data.startswith(b"wOFF"):
        return "font/woff"

    if data.startswith(b"wOF2"):
        return "font/woff2"

    if data.startswith(b"\x00\x01\x00\x00"):
        return "font/ttf"

    if data.startswith(b"OTTO"):
        return "font/otf"

    if suffix in TEXT_EXTENSIONS:
        try:
            data.decode("utf-8")
            return "text/plain"
        except UnicodeDecodeError:
            return "unknown"

    return "unknown"


def iter_theme_dirs(roots: Iterable[Path]) -> list[Path]:
    theme_dirs: list[Path] = []

    for root in roots:
        root = root.resolve()

        if not root.exists():
            continue

        if (root / "login" / "theme.properties").is_file() or (root / "theme.properties").is_file():
            theme_dirs.append(root)
            continue

        for child in sorted(root.iterdir()):
            if child.is_dir() and ((child / "login" / "theme.properties").is_file() or (child / "theme.properties").is_file()):
                theme_dirs.append(child)

    return theme_dirs


def read_text(path: Path, errors: list[str]) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        errors.append(f"{path}: text file is not valid UTF-8")
        return ""


def validate_theme(
    theme_dir: Path,
    *,
    max_file_bytes: int,
    max_theme_bytes: int,
    allow_ftl: bool,
) -> list[str]:
    errors: list[str] = []
    theme_dir = theme_dir.resolve()

    if not theme_dir.is_dir():
        return [f"{theme_dir}: theme directory not found"]

    props = theme_dir / "login" / "theme.properties"

    if not props.is_file():
        errors.append(f"{theme_dir}: missing login/theme.properties")
    else:
        props_text = read_text(props, errors)
        if "parent=" not in props_text:
            errors.append(f"{props}: missing parent= declaration")
        if "styles=" not in props_text:
            errors.append(f"{props}: missing styles= declaration")

    total_size = 0

    for path in sorted(theme_dir.rglob("*")):
        resolved = path.resolve()

        if not is_relative_to(resolved, theme_dir):
            errors.append(f"{path}: path escapes theme directory")
            continue

        if path.is_dir():
            continue

        if path.is_symlink():
            errors.append(f"{path}: symlinks are forbidden in themes")
            continue

        suffix = path.suffix.lower()

        if suffix in FORBIDDEN_EXTENSIONS:
            errors.append(f"{path}: forbidden extension {suffix}")
            continue

        if suffix not in ALLOWED_EXTENSIONS:
            errors.append(f"{path}: unsupported extension {suffix or '<none>'}")
            continue

        size = path.stat().st_size
        total_size += size

        if size > max_file_bytes:
            errors.append(f"{path}: file too large ({size} bytes > {max_file_bytes})")

        if path.name == "theme.properties" and path.parent not in {theme_dir, theme_dir / "login"}:
            errors.append(f"{path}: theme.properties must be at the theme root or login/theme.properties")

        data = path.read_bytes()
        detected = sniff_mime(path, data)

        expected_mime = IMAGE_MIME_BY_EXTENSION.get(suffix)
        if expected_mime and detected != expected_mime:
            errors.append(
                f"{path}: MIME/signature mismatch; expected {expected_mime}, detected {detected}"
            )

        if suffix == ".ftl" and not allow_ftl:
            errors.append(
                f"{path}: .ftl files are forbidden by default; set PAAS_ALLOW_THEME_FTL=1 only for trusted platform-owned templates"
            )

        if suffix in TEXT_EXTENSIONS:
            text = read_text(path, errors)

            # Exception for trusted Tailwind CDN
            text = re.sub(
                r'<\s*script\s+src="https://cdn\.tailwindcss\.com"\s*>\s*</\s*script\s*>',
                '',
                text,
                flags=re.IGNORECASE
            )

            for pattern in SUSPICIOUS_TEXT_PATTERNS:
                if pattern.search(text):
                    errors.append(f"{path}: suspicious active-content pattern: {pattern.pattern}")
                    break

    if total_size > max_theme_bytes:
        errors.append(
            f"{theme_dir}: theme too large ({total_size} bytes > {max_theme_bytes})"
        )

    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description="Validate Keycloak theme security policy")
    parser.add_argument(
        "paths",
        nargs="+",
        help="Theme directory or parent directory containing theme directories",
    )
    parser.add_argument(
        "--max-file-bytes",
        type=int,
        default=int(os.environ.get("PAAS_THEME_MAX_FILE_BYTES", "1048576")),
        help="Maximum bytes per file. Default: 1 MiB",
    )
    parser.add_argument(
        "--max-theme-bytes",
        type=int,
        default=int(os.environ.get("PAAS_THEME_MAX_THEME_BYTES", "10485760")),
        help="Maximum bytes per theme. Default: 10 MiB",
    )
    parser.add_argument(
        "--allow-ftl",
        action="store_true",
        default=os.environ.get("PAAS_ALLOW_THEME_FTL") == "1",
        help="Allow FreeMarker templates after scanning. Default: forbidden",
    )

    args = parser.parse_args()

    roots = [Path(p) for p in args.paths]
    theme_dirs = iter_theme_dirs(roots)

    if not theme_dirs:
        print("ERROR: no Keycloak theme directories found", file=sys.stderr)
        return 1

    all_errors: list[str] = []

    for theme_dir in theme_dirs:
        errors = validate_theme(
            theme_dir,
            max_file_bytes=args.max_file_bytes,
            max_theme_bytes=args.max_theme_bytes,
            allow_ftl=args.allow_ftl,
        )

        if errors:
            all_errors.extend(errors)
        else:
            print(f"VALID THEME: {theme_dir}")

    if all_errors:
        print("INVALID KEYCLOAK THEMES:")
        for error in all_errors:
            print(f"- {error}")
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
