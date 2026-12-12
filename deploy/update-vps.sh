#!/usr/bin/env bash
set -euo pipefail
exec bash "$(dirname "$0")/update-release.sh" prod "$@"
