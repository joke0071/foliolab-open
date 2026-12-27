# Local synthetic gates only. Both jobs use shallow checkouts, but the browser
# tests read the exact historical modules (including imports) with git show.
set -euo pipefail
readers=(
  9fcd74691f635ac48e7e9b9590f0a08b395be5df # SW664
  442ecec890db40caaeff093f164dd915621cc32d # storage kernel
  0c34d704e38a7d328999c62f29dbe77bac25d2fc # first v2 reader
)
missing=()
for sha in "${readers[@]}"; do
  git cat-file -e "$sha^{commit}" 2>/dev/null || missing+=("$sha")
done
if (( ${#missing[@]} )); then
  git fetch --depth=1 --no-tags --no-recurse-submodules --no-write-fetch-head origin "${missing[@]}"
fi
export GIT_NO_LAZY_FETCH=1 GIT_ALLOW_PROTOCOL=''
for sha in "${readers[@]}"; do
  git cat-file -e "$sha:src/atomic-storage.js"
done

for engine in "${@:?Missing W05 engine}"; do
  export W05_ENGINE="$engine"
  node tests/browser-w05-wallet-links.mjs
  node tests/browser-w05-encrypted-backup.mjs
  node tests/browser-w05-plain-backup.mjs
  node tests/browser-original-rescue.mjs
  node tests/browser-w05-backup-ui.mjs
  node tests/browser-wallet-sources.mjs
  node tests/browser-history-coverage-wallet.mjs
done
