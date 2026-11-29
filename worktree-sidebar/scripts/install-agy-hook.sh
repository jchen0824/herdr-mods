#!/bin/sh
# Installs the Antigravity (agy) auto-title hook for Herdr into ~/.gemini/config/.
# Copies herdr-agy-auto-title.sh and merges the "herdr-auto-title" entry into
# ~/.gemini/config/hooks.json without disturbing any existing hooks.
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SRC="$SCRIPT_DIR/herdr-agy-auto-title.sh"
if [ ! -f "$SRC" ]; then
  echo "install-agy-hook: missing $SRC" >&2
  exit 1
fi

CFG_DIR="$HOME/.gemini/config"
DEST_DIR="$CFG_DIR/scripts"
DEST="$DEST_DIR/herdr-auto-title.sh"
HOOKS_FILE="$CFG_DIR/hooks.json"

mkdir -p "$DEST_DIR"
cp "$SRC" "$DEST"
chmod 755 "$DEST"

export HOOKS_FILE DEST
python3 - <<'PY'
import json, os, sys

hooks_file = os.environ["HOOKS_FILE"]
dest = os.environ["DEST"]

data = {}
if os.path.exists(hooks_file) and os.path.getsize(hooks_file) > 0:
    try:
        with open(hooks_file, "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception as e:
        print(f"install-agy-hook: {hooks_file} is not valid JSON: {e}", file=sys.stderr)
        sys.exit(1)
    if not isinstance(data, dict):
        print(f"install-agy-hook: {hooks_file} root must be a JSON object", file=sys.stderr)
        sys.exit(1)

entry = {
    "PostInvocation": [
        {"type": "command", "command": dest, "timeout": 5}
    ],
    "Stop": [
        {"type": "command", "command": dest, "timeout": 5}
    ],
}
data["herdr-auto-title"] = entry

tmp = f"{hooks_file}.tmp.{os.getpid()}"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(data, f, indent=2)
    f.write("\n")
os.replace(tmp, hooks_file)
PY

echo "Installed agy auto-title hook -> $DEST and registered in $HOOKS_FILE"
