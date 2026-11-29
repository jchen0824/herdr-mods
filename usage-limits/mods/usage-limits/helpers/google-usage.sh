#!/bin/sh
# Prints Google AI subscription usage via the Antigravity CLI (`agy -p /usage --output-format json`)
# as one JSON line and exits.
#
# The CLI authenticates itself; this script reads no tokens or credential files,
# sends no model prompt, and starts no turn.
#
# Exit: 0 = printed the reply, 127 = agy CLI not found, 1 = no reply in 40 s.
# Override the binary with HERDR_USAGE_AGY_BIN.

if [ -n "${HERDR_USAGE_AGY_BIN:-}" ]; then
  AGY=$(command -v "$HERDR_USAGE_AGY_BIN" 2>/dev/null) || exit 127
else
  AGY=$(command -v agy 2>/dev/null) || {
    if [ -x "$HOME/.local/bin/agy" ]; then
      AGY="$HOME/.local/bin/agy"
    else
      exit 127
    fi
  }
fi

dir=$(mktemp -d "${TMPDIR:-/tmp}/herdr-google-usage.XXXXXX") || exit 1
out="$dir/out"

"$AGY" -p /usage --output-format json </dev/null >"$out" 2>/dev/null &
pid=$!

i=0
while [ "$i" -lt 200 ]; do
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.2
  i=$((i + 1))
done

if kill -0 "$pid" 2>/dev/null; then
  kill "$pid" 2>/dev/null
  wait "$pid" 2>/dev/null
  rm -rf "$dir"
  exit 1
fi

wait "$pid" 2>/dev/null
rc=$?

status=1
if [ "$rc" -eq 0 ] && [ -s "$out" ]; then
  cat "$out"
  status=0
fi
rm -rf "$dir"
exit $status
