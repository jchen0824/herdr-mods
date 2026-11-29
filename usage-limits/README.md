# usage-limits

A Herdr status-bar mod that tracks subscription usage limits, token spend, API balances, and active session context across AI coding tools:

- **Claude Code** (`claude` CLI `get_usage` control request)
- **Codex** (`codex app-server` `account/rateLimits/read`, with session-log fallback)
- **Google AI** (Antigravity `agy -p /usage --output-format json`: Gemini and Claude & GPT 5-hour and weekly buckets)
- **OpenCode** (local SQLite token spend)
- **DeepSeek** (API remaining balance)
- **Pi** (local session-file token spend)

![usage-limits](preview.png)

## Install

Copy `mods/usage-limits` into `~/.config/herdr-app/mods/usage-limits` (or run `make install MOD=usage-limits` from the repo root), then add a block referencing `"mod": "usage-limits"` to your layout's status bar.

Verify with:

```sh
herdr-app check ~/.config/herdr-app/mods/usage-limits
```

## Google AI subscription notes

The `google` provider runs `agy -p /usage --output-format json` via `helpers/google-usage.sh`. The CLI authenticates itself; the mod never reads tokens or credential files. Override the binary path with `HERDR_USAGE_AGY_BIN` if needed (falls back to `~/.local/bin/agy` when `agy` is not on the login shell's `PATH`).
