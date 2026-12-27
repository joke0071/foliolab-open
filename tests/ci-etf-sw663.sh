# Source inside a CI subshell so only the ETF checks see the old reader.
set -euo pipefail
readonly sw663=7562ec2e3837808f916876f1c9cb35dab4309ab0
if ! git cat-file -e "$sw663^{commit}" 2>/dev/null; then
  git fetch --no-tags --no-recurse-submodules --no-write-fetch-head --depth=1 origin "$sw663"
fi
SW663_ROOT=$(mktemp -d "${RUNNER_TEMP:?}/etf-sw663.XXXXXXXX")
export SW663_ROOT
git worktree add --quiet --detach "$SW663_ROOT" "$sw663"
trap 'chmod -R u+w "$SW663_ROOT"; git worktree remove "$SW663_ROOT"' EXIT
test "$(git -C "$SW663_ROOT" rev-parse HEAD)" = "$sw663"
chmod -R a-w "$SW663_ROOT"
