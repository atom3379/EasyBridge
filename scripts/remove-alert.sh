#!/usr/bin/env sh
# EasyBridge Alert module removal.
#
# Disables the module, stops a running server and deletes only Alert-owned
# files. Core, the main config and the order/transaction history are kept.
# Use --dry-run to list what would be removed first.
set -eu

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h | --help)
      echo "usage: remove-alert.sh [--dry-run]"
      exit 0
      ;;
    *)
      echo "remove-alert: unknown option $arg" >&2
      exit 2
      ;;
  esac
done

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"
MODULE_DIR="modules/alert"

if [ ! -d "$MODULE_DIR" ]; then
  echo "remove-alert: alert module is not installed (nothing to do)"
  exit 0
fi

echo "alert module found: $MODULE_DIR"
echo "Alert-owned files that would be removed:"
find "$MODULE_DIR" -type f | sed 's/^/  /'
echo "Kept: src/, tests/, README.md, package.json, .env and data/ (order and transaction history)."

if [ "$DRY_RUN" = "1" ]; then
  echo "[dry-run] no changes made"
  exit 0
fi

if [ -f ".env" ] && grep -q '^ENABLE_ALERT=' ".env"; then
  sed -i.bak 's/^ENABLE_ALERT=.*/ENABLE_ALERT=false/' ".env"
  rm -f ".env.bak"
  echo "ENABLE_ALERT=false written to .env"
fi

if command -v pkill >/dev/null 2>&1; then
  if pkill -f "src/index.ts" 2>/dev/null; then
    echo "stopped running EasyBridge server process(es)"
  else
    echo "no running EasyBridge server process found"
  fi
fi

case "$(cd -- "$MODULE_DIR" && pwd)" in
  "$ROOT"/*) rm -rf -- "$MODULE_DIR" ;;
  *)
    echo "remove-alert: refusing to delete outside the project root" >&2
    exit 1
    ;;
esac

echo "removed $MODULE_DIR"
echo "order and transaction history under data/ was preserved"
