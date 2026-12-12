#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT_DIR"
target=${1:?Missing deployment target}
shift
case "$target" in
  beta) base=/beta/; beta=1; service=meshcore-live-map-stage ;;
  prod) base=/; beta=0; service=meshcore-live-map ;;
  *) exit 2 ;;
esac
mode=${1:---auto}
case "$mode" in
  --auto|--frontend|--full) (( $# <= 1 )) || exit 2 ;;
  --rollback-frontend) [[ $# == 2 && $2 =~ ^[0-9]{8}T[0-9]{6}Z$ ]] || exit 2 ;;
  *) echo "Use --auto, --frontend, --full or --rollback-frontend RELEASE_ID" >&2; exit 2 ;;
esac
if [[ -z "${DEPLOY_HOST:-}" && -f .deploy.env ]]; then
  set -a
  . ./.deploy.env
  set +a
fi
SSH_KEY=${SSH_KEY:-"$ROOT_DIR/cntb"}
DEPLOY_HOST=${DEPLOY_HOST:?Set DEPLOY_HOST, e.g. root@your-server}
release=$(date -u +%Y%m%dT%H%M%SZ)
build=$(mktemp -d)
remote=
ssh_cmd=(ssh -i "$SSH_KEY" -o BatchMode=yes "$DEPLOY_HOST")
cleanup() {
  rm -rf "$build"
  if [[ $remote =~ ^/opt/\.meshcore-release\.[a-zA-Z0-9]+$ ]]; then
    "${ssh_cmd[@]}" "rm -rf -- '$remote'" || true
  fi
}
trap cleanup EXIT

if [[ $mode != --rollback-frontend ]]; then
  VITE_BASE_PATH="${VITE_BASE_PATH:-$base}" VITE_BETA="$beta" npm run build -- --outDir "$build/dist" --emptyOutDir
  # Only tracked runtime modules at repository root; no credentials or dev scripts.
  git ls-files -- ':/*.mjs' | grep -E '^[a-zA-Z0-9_-]+\.mjs$' > "$build/modules"
  grep -qx 'server.mjs' "$build/modules"
  mkdir "$build/runtime"
  while IFS= read -r file; do
    cp "$file" "$build/runtime/"
  done < "$build/modules"
  cp package.json package-lock.json "$build/runtime/"
  rm "$build/modules"
  cp "deploy/$service-storage.conf" "$build/storage.conf"
  cp deploy/rollback-vps.sh "$build/"
fi
cp deploy/apply-release.py "$build/"
remote=$("${ssh_cmd[@]}" 'mktemp -d /opt/.meshcore-release.XXXXXXXX')
[[ $remote =~ ^/opt/\.meshcore-release\.[a-zA-Z0-9]+$ ]] || exit 1
rsync -az -e "ssh -i $SSH_KEY -o BatchMode=yes" "$build/" "$DEPLOY_HOST:$remote/"
"${ssh_cmd[@]}" "python3 '$remote/apply-release.py' '$target' '$release' '${mode#--}' '${2:-}'"
url=${PUBLIC_URL:-"https://mapa.meshcore.cz$base"}
curl --fail --silent --show-error --max-time 20 "${url%/}/api/version"
printf '\n%s deployment %s completed: %s\n' "$target" "$release" "$url"
