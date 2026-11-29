# usage-limits

A compact status-bar strip and hover panel for AI coding subscription limits, token spend, account balances, and the focused terminal's session stats.

## What you see

- A right-aligned status-bar strip showing each enabled provider's icon and its active limit windows (5-hour, weekly, scoped), token spend, or remaining balance.
- Hovering over the strip opens a panel with full per-window bars, pace ticks, reset countdowns, last-updated timestamps, a manual refresh button, and a gear button for per-provider and per-window visibility settings.
- Supported providers: Claude Code, Codex, Google AI (via `agy`), OpenCode, DeepSeek, and Pi.

## How it behaves

- Polls installed, wanted providers every 5 minutes (missing CLIs every 60 minutes) via small shell helpers in `helpers/`.
- Never reads OAuth tokens or credential files for subscription providers: Claude (`claude`), Codex (`codex`), and Google AI (`agy`) authenticate themselves.
- Google AI (`providers/google.js` + `helpers/google-usage.sh`) queries `agy -p /usage --output-format json`, converts `remaining_fraction` to used percentage, ignores epoch-zero placeholder reset times (`1970-01-01T00:00:00Z`), and orders `5h` before `weekly` within each model group (`Gemini Models` as `5h` / `wk`, `Claude and GPT models` as `3P 5h` / `3P wk`).
- Adapts bar density automatically as horizontal space shrinks (bars → numbers → compact → brief).
- Persists provider state and user visibility preferences in Herdr shared state (`usage-limits.state`, `usage-limits.prefs`).

## Built from

- `mods/usage-limits/main.js`: `View` rendering the status bar, hover card, and settings panel.
- `mods/usage-limits/providers/`: one parser module per provider (`claude.js`, `codex.js`, `google.js`, `opencode.js`, `deepseek.js`, `pi.js`) registered in `providers/index.js`.
- `mods/usage-limits/helpers/`: shell scripts invoked via `exec("sh", ...)` with bounded timeouts.
- `mods/usage-limits/lib/`: pure state, report, formatting, preferences, balance, session, and view-model modules.

## Watch out

- `agy -p /usage --output-format json` cold-starts the Antigravity language server and can take 20–30 s; `providers/google.js` sets `timeout: 45000` and `helpers/google-usage.sh` bounds the child process to 40 s.
- `exec` inherits the login shell's `PATH`, which may omit `~/.local/bin`; `helpers/google-usage.sh` falls back to `$HOME/.local/bin/agy`.
- QuickJS rejects `??` mixed with `||` or `&&` without parentheses; keep expressions parenthesized.

## Done when

- `make check` passes (including `usage-limits/test/*.test.mjs`).
- `herdr-app check ~/.config/herdr-app/mods/usage-limits` passes with no errors.
- Running in Herdr displays Claude, Codex, Google AI (`5h`, `wk`, `3P 5h`, `3P wk`), and DeepSeek cleanly in the status bar with no `herdr-app status` errors.
