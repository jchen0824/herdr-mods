#!/bin/sh
# Prints DeepSeek's account balance as its API returns it and exits:
#   {"is_available":true,"balance_infos":[{"currency":"USD","total_balance":"8.16",...}]}
#
# The key is DEEPSEEK_API_KEY when set, else the one OpenCode stored for its DeepSeek
# provider. Only the balance leaves this helper: the key never does, and it goes to
# curl on stdin so it isn't in the process list.
#
# Exit: 0 = printed, 1 = no key, no curl, or the request failed.
# Override the database with HERDR_USAGE_OPENCODE_DB.

key=${DEEPSEEK_API_KEY:-}
if [ -z "$key" ]; then
  db=${HERDR_USAGE_OPENCODE_DB:-${XDG_DATA_HOME:-$HOME/.local/share}/opencode/opencode.db}
  bin=${HERDR_USAGE_SQLITE_BIN:-sqlite3}
  [ -f "$db" ] || exit 1
  command -v "$bin" >/dev/null 2>&1 || exit 1
  value=$("$bin" -readonly -batch -cmd '.timeout 2000' "$db" \
    "select value from credential where label = 'DeepSeek' and active = 1 limit 1;" 2>/dev/null) || exit 1
  key=$(printf '%s' "$value" | sed -n 's/.*"key"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')
fi
[ -n "$key" ] || exit 1
command -v curl >/dev/null 2>&1 || exit 1

printf 'url = "https://api.deepseek.com/user/balance"\nheader = "Authorization: Bearer %s"\nheader = "Accept: application/json"\n' "$key" \
  | curl -fsS -m 10 --compressed -K - 2>/dev/null
