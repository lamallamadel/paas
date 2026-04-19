#!/usr/bin/env bash
set -euo pipefail

# PaaS CLI installer — downloads the latest release from GitHub and installs it.
# Usage: curl -fsSL https://raw.githubusercontent.com/lamallamadel/paas/master/cli/install.sh | bash

REPO="lamallamadel/paas"
INSTALL_DIR="${PAAS_INSTALL_DIR:-$HOME/.paas/bin}"

detect_os() {
  local os
  os="$(uname -s)"
  case "$os" in
    Linux*)  echo "linux" ;;
    Darwin*) echo "darwin" ;;
    MINGW*|MSYS*|CYGWIN*) echo "windows" ;;
    *) echo "Unsupported OS: $os" >&2; exit 1 ;;
  esac
}

detect_arch() {
  local arch
  arch="$(uname -m)"
  case "$arch" in
    x86_64|amd64) echo "amd64" ;;
    aarch64|arm64) echo "arm64" ;;
    *) echo "Unsupported architecture: $arch" >&2; exit 1 ;;
  esac
}

main() {
  local os arch ext tag url tmpdir

  os="$(detect_os)"
  arch="$(detect_arch)"
  ext="tar.gz"
  [[ "$os" == "windows" ]] && ext="zip"

  echo "Detected: ${os}/${arch}"

  # Get latest release tag
  tag="$(curl -fsSL "https://api.github.com/repos/${REPO}/releases/latest" | grep '"tag_name"' | sed -E 's/.*"([^"]+)".*/\1/')"
  if [[ -z "$tag" ]]; then
    echo "ERROR: Could not determine latest release." >&2
    exit 1
  fi
  echo "Latest release: ${tag}"

  url="https://github.com/${REPO}/releases/download/${tag}/paas_${tag#v}_${os}_${arch}.${ext}"
  echo "Downloading: ${url}"

  tmpdir="$(mktemp -d)"
  trap 'rm -rf "$tmpdir"' EXIT

  curl -fsSL "$url" -o "${tmpdir}/paas.${ext}"

  if [[ "$ext" == "tar.gz" ]]; then
    tar -xzf "${tmpdir}/paas.${ext}" -C "$tmpdir"
  else
    unzip -q "${tmpdir}/paas.${ext}" -d "$tmpdir"
  fi

  mkdir -p "$INSTALL_DIR"
  mv "${tmpdir}/paas" "${INSTALL_DIR}/paas"
  chmod +x "${INSTALL_DIR}/paas"
  echo "Installed: ${INSTALL_DIR}/paas"

  # Add to PATH in shell profile if not already there
  add_to_path "$INSTALL_DIR"

  echo
  echo "Run 'paas setup' to complete initialization."
  echo "Then try 'paas version' to verify."
}

add_to_path() {
  local dir="$1"

  # Check if already in PATH
  if echo "$PATH" | tr ':' '\n' | grep -qx "$dir"; then
    return
  fi

  local profile=""
  if [[ -f "$HOME/.zshrc" ]]; then
    profile="$HOME/.zshrc"
  elif [[ -f "$HOME/.bashrc" ]]; then
    profile="$HOME/.bashrc"
  elif [[ -f "$HOME/.bash_profile" ]]; then
    profile="$HOME/.bash_profile"
  fi

  if [[ -n "$profile" ]]; then
    local line="export PATH=\"${dir}:\$PATH\""
    if ! grep -qF "$dir" "$profile" 2>/dev/null; then
      echo "" >> "$profile"
      echo "# PaaS CLI" >> "$profile"
      echo "$line" >> "$profile"
      echo "Added ${dir} to PATH in ${profile}"
      echo "Restart your shell or run: source ${profile}"
    fi
  else
    echo "Add ${dir} to your PATH manually."
  fi
}

main "$@"
