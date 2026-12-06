#!/usr/bin/env sh
# EasyBridge Alert module installer.
#
# The Alert module ships with the repository; installing it enables the
# ENABLE_ALERT flag and prints the OBS browser source URL. Core is never
# modified by this script.
set -eu

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h | --help)
      echo "usage: install-alert.sh [--dry-run]"
      exit 0
      ;;
    *)
      echo "install-alert: unknown option $arg" >&2
      exit 2
      ;;
  esac
done

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"
MODULE_DIR="modules/alert"

if [ ! -d "$MODULE_DIR" ]; then
  echo "install-alert: alert module not found at $MODULE_DIR" >&2
  exit 1
fi
echo "alert module found: $MODULE_DIR"

enable_alert() {
  if [ ! -f ".env" ]; then
    printf 'ENABLE_ALERT=true\n' > ".env"
    return
  fi
  if grep -q '^ENABLE_ALERT=' ".env"; then
    sed -i.bak 's/^ENABLE_ALERT=.*/ENABLE_ALERT=true/' ".env"
    rm -f ".env.bak"
  else
    printf 'ENABLE_ALERT=true\n' >> ".env"
  fi
}

if [ "$DRY_RUN" = "1" ]; then
  echo "[dry-run] would set ENABLE_ALERT=true in .env"
  echo "[dry-run] would leave the module at $MODULE_DIR"
else
  enable_alert
  echo "ENABLE_ALERT=true written to .env"
fi

echo ""
echo "Alert installed. Start EasyBridge, then add it as an OBS Browser Source:"
echo "  http://localhost:3000/alert/"
echo "Debug panel: set ALERT_DEBUG=true or open http://localhost:3000/alert/?debug=1"
