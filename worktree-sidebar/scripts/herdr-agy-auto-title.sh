#!/bin/sh
# Syncs the current Antigravity (agy) conversation title into its Herdr tab.
# Runs as a global agy lifecycle hook (PostInvocation / Stop). Never overwrites
# a custom name the user manually gave the tab.

[ -n "${HC_TERMINAL_ID:-}" ] || exit 0
[ -n "${ANTIGRAVITY_CONVERSATION_ID:-}" ] || exit 0
[ -n "${ANTIGRAVITY_LS_ADDRESS:-}" ] || exit 0
[ -n "${ANTIGRAVITY_CSRF_TOKEN:-}" ] || exit 0

HC=$(command -v hc 2>/dev/null || echo "$HOME/.local/bin/hc")
HERDR=$(command -v herdr-app 2>/dev/null || echo "$HOME/.local/bin/herdr-app")
[ -x "$HC" ] && [ -x "$HERDR" ] || exit 0

conv=$(curl -fsS -m 3 -X POST \
  "http://${ANTIGRAVITY_LS_ADDRESS}/product.v1.ConversationService/GetConversation" \
  -H "Content-Type: application/json" \
  -H "Connect-Protocol-Version: 1" \
  -H "x-antigravity-csrf-token: ${ANTIGRAVITY_CSRF_TOKEN}" \
  -d "{\"conversationId\":\"${ANTIGRAVITY_CONVERSATION_ID}\"}" 2>/dev/null) || exit 0

term=$("$HC" get "$HC_TERMINAL_ID" --json 2>/dev/null) || exit 0

export CONV_JSON="$conv"
export TERM_JSON="$term"
export HERDR_BIN="$HERDR"

python3 - <<'PY'
import json, os, re, subprocess

try:
    conv = json.loads(os.environ["CONV_JSON"])
    term = json.loads(os.environ["TERM_JSON"])
except Exception:
    raise SystemExit(0)

labels = term.get("labels") or {}
tab_id = labels.get("herdr.tab")
if not tab_id:
    raise SystemExit(0)

where = labels.get("where") or ""
cur_name = where.split(" / ", 1)[1].strip() if " / " in where else ""

ann_title = ((conv.get("annotations") or {}).get("title") or "").strip()
summary = ((conv.get("state") or {}).get("summary") or "").strip()
raw = ann_title or summary
raw = re.sub(r"\s+", " ", raw).strip()
if not raw or raw.lower() in ("(untitled)", "untitled", "antigravity", "agy"):
    raise SystemExit(0)
if len(raw) > 52:
    raw = raw[:51].rstrip() + "…"

marker = f"/tmp/herdr-agy-title-{re.sub(r'[^A-Za-z0-9_.-]', '_', tab_id)}"
prev_auto = ""
try:
    with open(marker, "r", encoding="utf-8") as f:
        prev_auto = f.read().strip()
except FileNotFoundError:
    pass

is_default = (
    not cur_name
    or cur_name.isdigit()
    or cur_name.lower() in ("antigravity", "agy")
    or (prev_auto and cur_name == prev_auto)
)
if not is_default or cur_name == raw:
    raise SystemExit(0)

payload = json.dumps({"id": tab_id, "name": raw}, ensure_ascii=False)
res = subprocess.run(
    [os.environ["HERDR_BIN"], "do", "tab.rename", payload],
    stdout=subprocess.DEVNULL,
    stderr=subprocess.DEVNULL,
    check=False,
)
if res.returncode != 0:
    raise SystemExit(0)

try:
    with open(marker, "w", encoding="utf-8") as f:
        f.write(raw)
except OSError:
    pass
PY
