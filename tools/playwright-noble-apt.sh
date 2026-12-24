#!/usr/bin/env bash
set -euo pipefail
# Use the Noble Ubuntu repositories for the pinned Firefox/WebKit dependencies.
# Touch only the single-source file shipped by packages-microsoft-prod.deb.
[[ "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 0
list=/etc/apt/sources.list.d/microsoft-prod.list
[[ ! -L "$list" ]] || exit 1
[[ -e "$list" ]] || exit 0
[[ -f "$list" && ! -e "$list.disabled" && ! -L "$list.disabled" ]] || exit 1
expected='deb [arch=amd64,arm64,armhf signed-by=/usr/share/keyrings/microsoft-prod.gpg] https://packages.microsoft.com/ubuntu/24.04/prod noble main'
if ! printf '%s\n' "$expected" | cmp -s - "$list"; then
  echo 'Unexpected microsoft-prod.list on Noble. No sources changed.' >&2
  exit 1
fi
sudo mv -T -- "$list" "$list.disabled"
