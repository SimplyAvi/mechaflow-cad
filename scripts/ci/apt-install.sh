#!/usr/bin/env bash
# Install system packages on a CI runner without letting a slow Ubuntu mirror
# take the whole job: cached downloads, a time limit per download attempt, and
# a second mirror. See docs/ci.md.
#
# Usage: apt-install.sh CACHE_DIR [--playwright BROWSER] [PACKAGE...]
set -euo pipefail

cache=$1
shift
browser=''
if [ "${1:-}" = '--playwright' ]; then
  browser=$2
  shift 2
fi
packages=("$@")

update_seconds=${APT_UPDATE_SECONDS:-60}
download_seconds=${APT_DOWNLOAD_SECONDS:-150}
archives=/var/cache/apt/archives

sudo tee /etc/apt/apt.conf.d/99mechaflow-ci >/dev/null <<'EOF'
Acquire::Retries "3";
Acquire::http::Timeout "30";
Acquire::https::Timeout "30";
APT::Keep-Downloaded-Packages "true";
EOF

mkdir -p "$cache"
if compgen -G "$cache/*.deb" >/dev/null; then
  echo "[stage] apt: reusing $(find "$cache" -name '*.deb' | wc -l | tr -d ' ') cached package files"
  sudo cp "$cache"/*.deb "$archives/"
fi

# Playwright knows which libraries its browser lacks; installing them here gives
# them the same cache and time limits as every other package.
add_playwright_packages() {
  local report found
  report=$(npx playwright install-deps --dry-run "$browser" 2>&1) || true
  if grep -q '^All system dependencies are installed' <<<"$report"; then return 0; fi
  found=$(sed -n '/^Missing system dependencies/,$s/^  \([a-z0-9][a-z0-9.+-]*\)$/\1/p' <<<"$report")
  if [ -z "$found" ]; then
    echo "Could not read the package list from 'playwright install-deps --dry-run':"
    echo "$report"
    return 1
  fi
  while read -r name; do packages+=("$name"); done <<<"$found"
}

download() {
  echo "[stage] apt: refreshing package lists (limit ${update_seconds}s)"
  sudo timeout "$update_seconds" apt-get update || echo 'apt-get update did not finish; trying the lists already on the runner.'
  if [ -n "$browser" ]; then add_playwright_packages || return 1; browser=''; fi
  [ "${#packages[@]}" -gt 0 ] || return 0
  echo "[stage] apt: downloading whatever ${#packages[@]} requested packages still need (limit ${download_seconds}s)"
  sudo timeout "$download_seconds" apt-get install -y --no-install-recommends --download-only "${packages[@]}"
}

started=$SECONDS
if ! download; then
  echo "::warning title=Slow or failing Ubuntu mirror::The first download attempt did not finish within ${download_seconds}s. Retrying from archive.ubuntu.com."
  # A half-finished download resumes from here.
  for file in /etc/apt/apt-mirrors.txt /etc/apt/sources.list /etc/apt/sources.list.d/*.sources; do
    [ -f "$file" ] && sudo sed -i 's/azure\.archive\.ubuntu\.com/archive.ubuntu.com/g' "$file"
  done
  if ! download; then
    echo "::error title=System package install failed::Could not download ${packages[*]:-the packages} from either Ubuntu mirror after $((SECONDS - started))s. Nothing in this repository was tested; re-run the job."
    exit 1
  fi
fi

if [ "${#packages[@]}" -gt 0 ]; then
  echo "[stage] apt: installing"
  sudo apt-get install -y --no-install-recommends --no-download "${packages[@]}"
fi

# Keep what this run needed for the next one.
rm -f "$cache"/*.deb
if compgen -G "$archives/*.deb" >/dev/null; then cp "$archives"/*.deb "$cache/"; fi
echo "[stage] apt: done in $((SECONDS - started))s"
