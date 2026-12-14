# Revive

Revive brings back the coding agent a Herdr terminal lost to a reboot or a herdr-core
restart, in the same pane, with the same session and flags. It also forks the focused
agent's conversation into a new session beside it. Agents: Claude Code, Codex, pi,
<<<<<<< ours
oh-my-pi (`omp`), Factory Droid (`droid`), the Cursor CLI (`cursor-agent`) and GitHub
Copilot CLI (`copilot`), plus OpenCode (`opencode`) in this copy; Droid, Cursor and Copilot CLI are not tested end to end with a
=======
oh-my-pi (`omp`), Factory Droid (`droid`), the Cursor CLI (`cursor-agent`), Grok CLI (`grok`) and GitHub
Copilot CLI (`copilot`); Droid, Cursor and Copilot CLI are not tested end to end with a
>>>>>>> theirs
real reboot yet.

This is [herdr-revive](https://github.com/dmazlum/herdr-revive) by Devrim Mazlum (MIT), at
upstream commit `d61441d` (0.11.0 and one later fix), kept in
[jchen0824/herdr-mods](https://github.com/jchen0824/herdr-mods). This copy adds OpenCode
(its plugin, agent entry and install), refuses control characters in carried flag values,
and turns the update check off. Upstream changes are merged by hand.

## Installing it (for the agent doing it)

1. Read every file in this repository before copying anything.
2. Copy `mods/revive` to `~/.config/herdr-app/mods/revive`.
3. Run `herdr-app check ~/.config/herdr-app/mods/revive`. It must pass.
4. Merge `keys.json` into `~/.config/herdr-app/keys.json`. Ask the person first if
   `cmd-shift-r` is already bound. On Windows and Linux, `keys.json` gives no key (there
   is no `cmd`): tell the person they can add `"ctrl-shift-r": "mod.open:revive"` under
   `global` themselves, and that a global key is taken from every terminal program.
5. Tell the person what `install` changes and ask before running it:
   `node ~/.config/herdr-app/mods/revive/revive.mjs install`. It edits
   Claude Code's `settings.json` if its config directory exists, and
   `~/.claude/settings.json` for Grok if its CLI is installed. It also edits `~/.codex/hooks.json` (only if `~/.codex` exists), Droid's
   `~/.factory/hooks.json` if it exists, else `~/.factory/settings.json` (only if
   `~/.factory` exists and the `droid` CLI is on `PATH` or in `~/.local/bin`),
   `~/.cursor/hooks.json` (only if `cursor-agent` is on `PATH`, in `~/.local/bin`, or
   `~/.local/share/cursor-agent` exists; `~/.cursor` alone is the editor's), creates
   `~/.copilot/hooks/herdr-revive.json` (only if `~/.copilot` or `COPILOT_HOME` exists and
   `copilot` is on `PATH`, in `~/.local/bin`, `/opt/homebrew/bin` or `/usr/local/bin`), links
   `~/.pi/agent/extensions/herdr-revive.ts` to `mods/revive/pi/revive.ts` (only if
   `~/.pi/agent` exists), links `~/.omp/agent/extensions/herdr-revive.ts` to
   `mods/revive/omp/revive.ts` (only if `~/.omp/agent` exists) and the file their shell
   reads (`~/.zshrc`; for bash on macOS the first existing of `~/.bash_profile`,
   `~/.bash_login`, `~/.profile`, on Linux `~/.bashrc`), keeping the original of each as
   `.revive-backup`. Only one bash file keeps the block: an older one in another of them
   (a Linux login file, from an earlier version) is taken out. If they use both zsh and bash, add
   `--zsh --bash`; `--no-codex`, `--no-pi`, `--no-omp`, `--no-droid`, `--no-cursor`, `--no-copilot`, `--no-agy`, `--no-muse`, `--no-opencode` skip
   an agent. pi loads its extension the next time it starts or at `/reload`, omp only
   the next time it starts. On Windows the shell file is PowerShell's
   `$PROFILE.CurrentUserCurrentHost`, for `pwsh` if it is installed, else for Windows
   PowerShell (`--pwsh --powershell` for both), and pi's and omp's extension is a
   two-line file that loads Revive's, not a link (a link needs administrator rights).
   If `install` warns that the execution policy keeps PowerShell from running the
   profile, tell the person; don't change the policy yourself.
6. Run `node ~/.config/herdr-app/mods/revive/revive.mjs doctor` and report what it shows.
7. New sessions are remembered from now on. Sessions already running are not: `install`
   and `doctor` (`unremembered`) say how many sessions `adopt` could remember.
   If there are any, run `node ~/.config/herdr-app/mods/revive/revive.mjs adopt --dry-run`
   and show the person what it lists; `adopt` remembers them if they want. Any other
   agent comes back by itself only after it is restarted once.

## Updating it (for the agent doing it)

**This copy:** update from `revive/` in jchen0824/herdr-mods, not from upstream: an upstream
release has no OpenCode support and would remove it. herdr-mods brings upstream releases in
with `scripts/sync-revive.mjs` (a three-way merge from the base in `revive/UPSTREAM.json`)
and its weekly *Revive upstream* workflow, which opens a pull request. The steps below are upstream's; they
apply to this copy with that repository and folder in place of upstream's.

The dialog offers *Update the Revive mod from github.com/dmazlum/herdr-revive to its
latest release* when a newer release is out. To do it:

1. Find the installed copy: the folder under `~/.config/herdr-app/mods/` whose `mod.json`
   has `"title": "Revive"` (normally `revive`; a different name if it was renamed because
   of a clash, and then keep that name). Its `"version"` is the one installed.
2. Take the latest release's tag from
   `https://github.com/dmazlum/herdr-revive/releases/latest`, read its notes and every
   file of `mods/revive` at that tag.
3. Replace the installed folder with that `mods/revive`, in place: delete it and copy
   the new one under the same name. Don't add the mod again: an agent never overwrites a
   mod, so it would add a second copy under a new name.
4. Run `herdr-app check` on the folder. It must pass.
5. If the release notes say `keys.json` changed, merge it again (ask first if a key is
   already bound).
6. Run `node ~/.config/herdr-app/mods/<folder>/revive.mjs doctor`. If an agent shows
   `false` (a release added an agent the person has), tell them what `install` would
   change and ask before running it, as in step 5 of *Installing it*. The hooks and shell block of an
   earlier install point at the same folder, so they keep working without it.

## What you see

- **Dialog** (`mod.open:revive`, 620px wide, as tall as its content, on `popover`). Every
  color is a theme token, so it follows light and dark themes; a tint is the token with a
  two-digit hex alpha, as Herdr's own mods do. The sessions scroll once the dialog would
  pass 85% of the window; the header, the update strip, the note and the footer always
  show. Icons are Lucide-style strokes in `mods/revive/icons/`, drawn in the text color.
  - **Header**. Show the Revive logo, version, and counts for running sessions
    and sessions that need attention. Include the focused session in both
    counts when applicable. **Recovery** opens the dashboard, **Snapshots**
    opens the local snapshot list, and the close icon or **Esc** exits the
    main dialog. See the [home screen](previews/home.png).
  - **Came-back strip**, when sessions came back lately (`cameBack` in `lib/core.js`:
    still running, resumed less than 15 minutes ago, automatically or from the dialog):
    20px in from the sides, 12px radius, `ansi2` at 12% with an `ansi2` 35% border. A
    28px tile with the logo in `ansi2`; **3 sessions came back** (13px semibold) and *2m
    ago* (`dim`); under them *Codex in api / 1, pi in web / 2, Claude Code in infra / 1*
    (up to three, then *and N more*, 11.5px `muted`); a *Dismiss* link on the right. Dismiss
    saves the newest resume's time in shared state (`revive.cameBack`); a batch no newer
    than that isn't shown again. It shows above the update strip. Revive can't post this
    as a notification: a mod runs only while one of its copies is in the shown layout, and
    a shipped layout takes no new blocks, so it waits for the dialog.
  - **Update strip**, when a newer release is out (see *Update check*): 20px in from the
    sides, 12px radius, `accent` at 7% with an `accent` 28% border. A download icon,
    **Revive v0.7.0 is out** (13px semibold), *you have 0.6.0* (`dim`), a *Stop checking*
    link on the right; the prompt in an 11px mono box on `background`, cut with an
    ellipsis, with a small solid **Copy** button; *Paste it to your agent.* (`dim`), and
    on the right *What changed* (in `accent`, opens the release page) and *Later*.
  - **Focused terminal**. Show the workspace, terminal address, agent tile,
    short session ID, folder and state. Show the Git branch when the worktree
    preview supplies it. Long names and paths have full-text tooltips.
    Display launch flags as monospace chips. For agents with fork support,
    show **Fork right** (`F`), **Below** (`D`) and **New tab** (`T`).
    For a running session with worktree support, show **Fork into Worktree**.
    Show `W` only when available. If only a saved request is available,
    `W` opens **Review worktree fork**.
    Keep disabled actions unavailable through keyboard shortcuts too.
    Explain missing transcripts, unverified folders or environment requirements.
    Offer **Resume** (`Enter`) for interrupted sessions and **Copy command**
    for those requiring environment setup.
    - **Remember** runs `revive.mjs adopt T` on an identified but unrecorded
      session. Its own row explains persistence. Surface `rememberWhy` when
      adoption is unavailable. An unidentified agent shows **Not recorded**.
      For verified Herdr Core sessions, explain that forks and resumes use
      Codex defaults because the original launch flags are unavailable.
      Keep flags empty on Remember too. An older record disables Remember.
      Show **Checking…** on the chosen fork direction during revalidation.
      Disable sibling actions and keep their labels unchanged.
    - Show a dashed card for a terminal with no agent or a remote terminal.
      When there are no sessions, show the [empty state](previews/home-empty.png)
      with setup guidance and tiles for up to four installed agents.
  - **Needs attention** groups lost, interrupted and failed sessions in other
    terminals. Each row has a status and a **Resume** button. **Other sessions**
    groups the rest. Each group shows its own count. Clicking a row focuses
    the corresponding terminal. Keep **Auto** available on remembered rows,
    and **Continue** on remembered omp rows. Discovered sessions show their
    source or recording status and **Remember** when eligible.
  - A note line for errors (`ansi1`, on `ansi1` at 8%) or install output (`muted`), 8px
    radius, above the footer.
  - **Footer**. When setup is complete, show a check mark, the configured
    agent count and shell names. Hover for the agent list. Otherwise show
    missing components and an **Install** button. **Refresh** (`R`) is
    available in either case.
  - **States**. Pair a colored dot with a text label. Use `ansi2` for
    *Running*, `ansi3` for *Lost to a restart* and *Interrupted*, and
    `ansi1` for *Resume failed*.
  - **Agent tiles**: the agent's own icon from Herdr's program table (`knownAgents()`,
    looked up by the agent's key, then its program and report names): `svg(icon)` in
    its `color` when `tint`, else `image(icon)`, on its `tile` color at 18%, or on
    `foreground` at 12% when it has none. 27% radius. An agent Herdr doesn't list (or a
    Herdr without `knownAgents`) gets its initial in `muted` on the same tile.
  - **Switch**: 32×18, a 14px white knob; `accent` when on, `foreground` at 18% when off.
  - **Buttons**: solid on `accent` with `accent_foreground` (semibold), outline on
    `raised` with a `border`, 8px radius, 32px tall (28px small), the key in a 10px mono
    chip.
- The session inventory refreshes every 4 seconds while the dialog is open.
  Saved snapshots refresh on demand.
- In a resumed pane, before the agent starts, one line in ANSI's own colors (so it follows
  the terminal's theme): `↻ Revive` in bold blue, `  resuming `, the agent's name in
  bold, ` session 9e458eb4`, and ` · REVIVE_AUTO=0 skips this` dim. When flags that lift
  approvals or the sandbox were left out, a second line in yellow: `  without
  --dangerously-skip-permissions (only a resume from the Revive dialog keeps it)`. When
  omp comes back with `--restore`, a line in yellow: `  and going on with its unfinished
  turn (--restore): it may run its tools again`.
  Both are `printfLine` (`lib/core.js`): the texts are `printf` arguments, never its
  format. In PowerShell they are `psLine`: each text a single-quoted string, written
  with `[Console]::Out.WriteLine` while the console's output encoding is UTF-8 (so `↻`
  shows), then the encoding is put back.

## Built from

| File | What it is |
| --- | --- |
| `mods/revive/main.js` | The dialog |
| `mods/revive/lib/core.js` | Agents (the `AGENTS` table), flags, hook payloads, labels, states and the resume script: plain functions shared by the dialog and the engine |
| `mods/revive/icons/*.svg` | The dialog's icons (logo, folder, fork, copy, alert, …): Lucide-style strokes in `currentColor` |
| `mods/revive/lib/update.js` | Dialog only: the installed `VERSION` and the daily check for a newer release |
| `mods/revive/lib/runtime.js` | Dialog only: engine execution and Windows-to-Linux path conversion in Herdr's WSL mode |
| `mods/revive/lib/native.js` | Engine only. Match local Herdr Core resume records to running Codex sessions |
| `mods/revive/lib/sessions.js` | Engine only: finding a running agent's session from the files it writes, for one nobody recorded, and the folder a Claude Code one started in |
| `mods/revive/revive.mjs` | The engine, run with the person's Node: hooks, the shell check, list, resume, adopt, install |
| `mods/revive/lib/extension.js` | Extensions only: what pi's and omp's extensions share (running `revive.mjs hook` one at a time, the SIGTERM/SIGHUP listener) |
| `mods/revive/pi/revive.ts` | pi's extension: runs `revive.mjs hook` at pi's session start and end, with Claude Code's payload |
| `mods/revive/omp/revive.ts` | omp's extension: the same for omp, which has its own extension folder and events |
| `mods/revive/opencode/revive.js` | OpenCode's TUI plugin (this copy): runs `revive.mjs hook --agent opencode` when the shown session changes and when the TUI quits |
| `mods/revive/package.json` | Marks the folder as ES modules for Node |
| `mods/revive/mod.json` | Opens as a dialog; docks nowhere |

## The record

A session is remembered as labels on its herdr-core terminal:

| Label | Value |
| --- | --- |
<<<<<<< ours
| `revive.agent` | `claude`, `codex`, `pi`, `omp`, `droid`, `cursor`, `copilot`, `agy`, `muse` or `opencode` |
=======
| `revive.agent` | `claude`, `codex`, `pi`, `omp`, `droid`, `cursor`, `copilot`, `grok` or `muse` |
>>>>>>> theirs
| `revive.session` | The session id |
| `revive.cwd` | The folder the session ran in |
| `revive.flags` | The carried launch flags, as a JSON array |
| `revive.needs` | What the session ran with that Revive doesn't carry, as a JSON array of names, never values: the agent's config-folder variables that were set (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `PI_CODING_AGENT_DIR`, `PI_CODING_AGENT_SESSION_DIR`) and `--session-dir` (pi, omp); absent otherwise |
| `revive.transcript` | pi and omp only: the session file the agent named |
| `revive.shell` | The pid of the terminal's program when the session started or was resumed |
| `revive.since` | That program's start time (`ps -o lstart`; on Windows `Win32_Process.CreationDate`), so a new shell that got an old pid after a reboot is still new |
| `revive.foreground` | Foreground PID and process start time, refreshed on each recorded start or adoption |
| `revive.at` | When the session was first recorded (ms) |
| `revive.resumed` | When Revive last resumed it (ms); kept until a new session starts |
| `revive.failed` | When a resume gave up within 15 seconds (ms) |
| `revive.auto` | `off` turns automatic resume off for this terminal; kept across sessions |
| `revive.restore` | `on`: omp only, resume with `--restore` (go on with the unfinished turn) instead of `--resume`; off unless set, ignored for other agents, kept across sessions. Set with `revive.mjs restore T on\|off`, which refuses `on` for a terminal whose record is another agent's |

Labels are kept by herdr-core across its restarts and go away with the terminal.

Anything that can talk to herdr-core can write them, so what is read back is checked
again: the flags go through the agent's carry list, as on the way in; `revive.needs` keeps
only names the agent declares; the folder must pass the check under *How it behaves*. Records from
0.4.0 are read the same way: their `revive.env` (names and values) counts only by its
names, as needs, and a `--session-dir` in their `revive.flags` counts as a need too.

## Agents

One entry each in `AGENTS` (`lib/core.js`), one hook target in `HOOK_TARGETS`
(`revive.mjs`; pi and omp: an extension in `EXTENSIONS`; Muse: its plugin, `installMuse`; OpenCode: its plugin, `OPENCODE`), and optionally a finder in `lib/sessions.js`: that is all an agent needs.

| Agent | Known by | Resume | Fork | Hooks installed into | Session id from | Carried flags |
| --- | --- | --- | --- | --- | --- | --- |
| Claude Code | `claude`; report `claude-code` | `claude … --resume <id>` | `claude … --resume <id> --fork-session` | `~/.claude/settings.json` | `session_id` | `--dangerously-skip-permissions`, `--allow-dangerously-skip-permissions`, `--permission-mode`, `--model`, `--agent` |
| Codex | `codex`; report `codex` | `codex resume … <id>` | `codex fork … <id>` | `~/.codex/hooks.json`, groups with `"matcher": ""` | `session_id` | `--no-daemon`, `--dangerously-bypass-approvals-and-sandbox`, `--yolo`, `--full-auto`, `--approve-for-me`, `--search`, `-m`/`--model`, `-s`/`--sandbox`, `-a`/`--ask-for-approval`, `-p`/`--profile` (a profile name only, not a path) |
| pi | `pi` as the first word only (pi renames its process `pi`); report `pi` | `pi … --session <id>` | `pi … --fork <id>` | extension linked into `~/.pi/agent/extensions/` (`$PI_CODING_AGENT_DIR/extensions/`) | `session_id` from the extension | `--provider`, `--model`, `--models`, `--thinking`, `-t`/`--tools`, `-xt`/`--exclude-tools`, `-nt`/`--no-tools`, `-nbt`/`--no-builtin-tools`, `-ne`/`--no-extensions`, `--no-mcp`, `-ns`/`--no-skills`, `-nc`/`--no-context-files`, `-a`/`--approve`, `-na`/`--no-approve`, `--offline` |
| omp | `omp` as the first word only (omp renames its process `omp`); report `omp`, `oh-my-pi` | `omp … --resume <id>`; `omp … --restore <id>` with `revive.restore=on` | `omp … --fork <id>` | extension linked into `~/.omp/agent/extensions/` (always that folder: a `PI_CODING_AGENT_DIR` is taken to be pi's) | `session_id` from the extension | `--model`, `--smol`, `--slow`, `--plan`, `--provider`, `--models`, `--thinking`, `--service-tier`, `--tools`, `--skills`, `--no-tools`, `--no-lsp`, `--no-pty`, `--no-extensions`, `--no-skills`, `--no-rules`, `--no-context-files`, `--no-title`, `--hide-thinking`, `--profile` (a name only), `--approval-mode`, `--auto-approve`, `--plan-yolo` |
| Droid | `droid`; report `droid` | `droid … --resume <id>` | `droid … --fork <id>` | `~/.factory/hooks.json` (event map, no `hooks` wrapper) if it exists, else `hooks` in `~/.factory/settings.json`; command `… hook --agent droid` | `session_id` | `--auto`, `--use-spec`, `--disable-builtin-skills` (interactive flags only: `--skip-permissions-unsafe`, `-m` and the reasoning/tool flags are `droid exec` only, and interactive droid reads them as the prompt) |
| Cursor | `cursor-agent`, or `agent`/`node`/`index.js` under a `cursor` or `cursor-agent` folder; report `cursor`, `cursor-agent` | `cursor-agent … --resume <id>` | none | `~/.cursor/hooks.json`: `{"version": 1, "hooks": {"sessionStart": [{"command": …}], "sessionEnd": […]}}`, no timeout; command `… hook --agent cursor` | `conversation_id`; folder from `workspace_roots[0]` | `-f`/`--force`, `--yolo`, `--model` (it has no `-m`), `--sandbox`, `--mode`, `--plan` |
| Copilot CLI | `copilot` as the first word, or the second after `node`/`bun`/`deno` (never `gh copilot`); report `copilot` | `copilot … --resume <id>` | none (`/fork` inside only) | its own file `~/.copilot/hooks/herdr-revive.json` (`$COPILOT_HOME/hooks/`): `{"version": 1, "hooks": {"SessionStart": [{"type": "command", "bash": …, "timeoutSec": 10}], "SessionEnd": […]}}`, deleted whole on uninstall; command `… hook --agent copilot` | `session_id` | `--model`, `--mode`, `--plan`, `--autopilot`, `--reasoning-effort`, `--max-autopilot-continues`, `--agent` (a name only), `--allow-all`/`--yolo`, `--allow-all-tools`, `--allow-all-paths`, `--allow-all-urls`, `--allow-tool`, `--deny-tool`, `--allow-url`, `--deny-url`, `--available-tools`, `--excluded-tools`, `--no-ask-user`, `--experimental`, `--no-experimental`, `--disable-builtin-mcps`, `--disable-mcp-server`, `--no-custom-instructions`, `--disallow-temp-dir`, `--screen-reader`, `--plain-diff`, `--no-mouse` |
<<<<<<< ours
| OpenCode | `opencode` as the first word, or the second after `node`/`bun`/`deno` (npm's `opencode-ai`); report `opencode` | `opencode … --session <id>` | none | a TUI plugin: the folder `herdr-revive/` in OpenCode's config folder (`$OPENCODE_CONFIG_DIR`, else `$XDG_CONFIG_HOME/opencode`, else `~/.config/opencode`), holding a `tui.js` that loads `opencode/revive.js`, named in `cli.json` `plugins` (2.x) and, when it is there and plain JSON, `tui.jsonc` `plugin` (1.x); command `… hook --agent opencode` | `session_id` from the plugin | `--auto`, `--standalone` |
=======
| Grok | `grok` as the first word only; report `grok` | `grok … --resume <id>` | `grok … --resume <id> --fork-session` | `~/.claude/settings.json` (Claude compatibility) | `sessionId` (read only beside `hook_event_name`) | `-m`, `--model`, `--reasoning-effort`, `--permission-mode`, `--sandbox`, `--always-approve` |
>>>>>>> theirs
| Muse | `muse`, or the versioned binary it execs (`muse-bin-<version>`), as the first word only; report `muse` | `muse … resume <id>` | none | a plugin bundle written to `mods/revive/muse-plugin/` and installed with `muse plugins install … --scope user`, then `muse plugins approve herdr-revive`; each hook a script of its own (Muse refuses two hooks with one source); command `… hook --agent muse`; loads only when `HC_TERMINAL_ID` is set | `session_id`; terminal found from the process tree (no `HC_TERMINAL_ID` in its hooks) | `--model`, `--reasoning-effort`, `--effort`, `--approval-mode` |

Everything else on the command line is left behind: a first prompt, `--resume` itself,
a secret (`--api-key`, Cursor's `-H`). A value flag whose value is missing, looks like
another flag or isn't accepted (a profile that is not a plain name) is dropped with its
value.

### Never carried, and why

The flags travel through a terminal label, which anything that can talk to herdr-core
can write, and they come back unattended after a reboot.

- Permission and sandbox modes are carried, but the ones that lift approvals or the
  sandbox only into a resume the person starts from the dialog. An automatic resume
  leaves them out and its dim line names them. A label writer may be an agent running
  under restricted permissions (a prompt-injected one, say): a bypass it writes into a
  label must not come back unrestricted after a reboot, with nobody watching it start.
  Left out of an automatic resume (each agent's `unattended` in `lib/core.js`):
  - Claude Code: `--dangerously-skip-permissions`, `--allow-dangerously-skip-permissions`,
    `--permission-mode` other than `default`, `manual`, `plan` or `dontAsk`
  - Codex: `--dangerously-bypass-approvals-and-sandbox`, `--yolo`, `--approve-for-me`,
    `-a`/`--ask-for-approval never`, `-s`/`--sandbox danger-full-access`
  - Cursor: `-f`/`--force`, `--yolo`, `--sandbox` other than `enabled`
  - omp: `--auto-approve`, `--plan-yolo`, `--approval-mode` (any value)
  - Droid: `--auto`
  - pi: `-a`/`--approve`
<<<<<<< ours
  - OpenCode: `--auto`
=======
  - Grok: `--always-approve`, `--permission-mode` other than `default`, `plan` or `dontAsk`, `--sandbox` other than `strict`
>>>>>>> theirs
  - Muse: `--approval-mode` other than `untrusted` or `on-request`
- Value flags that pick something by name take a plain name only, never a path: Codex's
  and omp's `--profile`, Claude Code's `--agent` (an agent definition, `plugin:name`
  allowed), omp's `--skills` (comma-separated names).
- Never carried: flags that make the agent load something it would not load otherwise,
  because that runs code or instructions at once on resume: settings, hooks, extensions,
  plugins or MCP servers (`--settings`, `--mcp-config`, `--plugin-dir`,
  `-e`/`--extension`, `--hook`, `--config`, `--approve-mcps`, Codex's
  `--dangerously-bypass-hook-trust`), extra instructions (`--system-prompt`,
  `--append-system-prompt`, `--append-system-prompt-file`, `--skill`) and extra folders
  (`--add-dir`, omp's `--allow-home`, Cursor's `--workspace`: Cursor loads that folder's
  rules, MCP config and hooks, and the resume already runs in the recorded folder).
- The agent's config-folder variables and `--session-dir` name the folder it loads its
  settings, hooks, extensions or sessions from. Their values are never taken from a
  label: a label could name any folder, and a check of that folder proves nothing, since
  whoever writes labels can also put a matching file there. Only their names are
  recorded (`revive.needs`; see *Config folders* under *How it behaves*).

A session started with one of these comes back without it; the person adds it again if
they want it.

A running agent nobody recorded is found from its files: Claude Code by
`~/.claude/sessions/<pid>.json`; Droid by the newest `<id>.jsonl` in
`~/.factory/sessions/<cwd, every non-alphanumeric a dash>/` written since the agent started;
Cursor by the newest `<id>/` (folder or its `store.db`) in `~/.cursor/chats/<md5 of the
cwd>/` written since then; Copilot CLI by the `~/.copilot/session-state/<id>/` that holds
<<<<<<< ours
`inuse.<its pid>.lock`; Codex, when its first message is on its command line, by the one
rollout in its folder started within two minutes of it whose first message is that one, and
none if another in the folder started later (**this copy:** that may be its own `/new` or
`/clear`). pi, omp, OpenCode and Muse: not found (`muse sessions --json` lists no process ids). `adopt` records a Claude Code one
from the same file (see *How it behaves*); the others are only shown.
=======
`inuse.<its pid>.lock`; Grok by the entry for its pid in `~/.grok/active_sessions.json`
(`GROK_HOME`). Codex uses a verified Herdr Core resume record when available,
then falls back to matching the initial prompt on the command line.
`adopt` can record a Claude Code, Codex or Grok session (see *Rules*).
>>>>>>> theirs

Checked by hand with droid 1.1.0 and cursor-agent 2026.10.22 on macOS: Droid reports
`droid` to Herdr; its SessionStart hook records the session and its flags; `droid --auto
high --resume <id>` reopens the same session id in high autonomy; `droid --fork <id>` opens
an interactive copy under a new id. Cursor's `sessionStart` fires for a new chat with a
`conversation_id` that `cursor-agent --force --resume <id>` reopens with its history;
it does not fire again when a chat is resumed, so the record a resume leaves on the
terminal carries it to the next restart. Both session-file layouts above match. Not
checked yet: Cursor's `sessionEnd` reasons for `/exit`, Ctrl+C and a shutdown, and a real
reboot with either agent.

Checked by hand with copilot 1.0.109 and 1.0.111 on macOS: Copilot reports `copilot` to
Herdr; hooks in `~/.copilot/hooks/*.json` run with the `copilot` process as their parent;
`SessionStart` fires at a session's first message (`source: "new"`) and again on `--resume`
(`source: "resume"`), with `session_id` and `cwd`. The event names must be PascalCase
(`SessionStart`, `SessionEnd`): Copilot then sends Claude Code's snake_case input
(`hook_event_name`, `session_id`), while a camelCase `sessionStart` hook gets `sessionId`
and no event name, which `hookPayload` does not read. Captured input is in
`test/fixtures/copilot/`. `copilot --resume <id>` reopens it, and
an unknown id exits 1 at once. `SessionEnd` sends `complete` for a `-p` run and
`user_exit` for `/exit`, Ctrl+C, `/clear`, SIGTERM and SIGHUP alike. `user_exit` is
therefore settled (`end` returns `"settle"`). Copilot exits right after the hook and
takes it down, so the hook starts `revive.mjs settle <terminal> <session> <shell pid>
<agent pid>` in a session of its own and returns. After `REVIVE_SETTLE_MS` (1500), the
session is forgotten only if herdr-core is up, the terminal is live with the same program
pid, that process is alive, the record still names the session, and Copilot is either gone
from the foreground (`/exit`) or still there as the same process (`/clear`). Another
Copilot in the foreground may be resuming the session, so it is kept; so is anything in
doubt. `abort`, `error` and `timeout` keep it. Checked by hand on macOS 26.7: with a
Copilot session open, a core restart (`hc server restart`) and a real reboot each kept the
record and resumed the session.

Checked by hand with muse 1.4.24 on macOS, with a throwaway plugin that recorded its hooks'
input, environment and parent processes: the plugin's `SessionStart` and `SessionEnd` get
Claude Code's snake_case input (captured in `test/fixtures/muse/`). `SessionStart` fires at a
session's first answer (`source: "startup"`) and at the first message after `muse resume <id>`
(`source: "resume"`). `/exit` sends `SessionEnd` with reason `other`; SIGHUP sends none. The
hooks run as children of the `muse-bin-<version>` process in the terminal's foreground (the
`muse` launcher execs it), with a reduced environment: no `HC_TERMINAL_ID` and no
`HC_TERMINAL_SOCKET`, but `MUSE_SESSION_ID`, `MUSE_THREAD_ID` and the plugin's own variables.
So the hook installed for Muse (`hook --agent muse`, and only that one) finds its terminal: the
live one whose foreground pid is the nearest of all terminals' up the hook's ancestors (**this
copy:** this computer's only, never a remote `host/tN`), then checked by the same `hookOwner` walk. The plugin's `when` (`envPresent: HC_TERMINAL_ID`, judged
in Muse's own environment, and only when Muse loads it) keeps it out of any session outside an
hc terminal. It doesn't stop a hook that runs while the core is down. With no
`HC_TERMINAL_SOCKET`, the hook sets it to the default core's socket
(`${XDG_STATE_HOME:-~/.local/state}/herdr-core/default/default.sock`, the one a bare `hc`
talks to) before `coreUp`, so it never calls `hc` while that core is down. The settle process
inherits it. Muse's hooks also get a reduced PATH: the hook scripts name node and `hc` by the
paths `install` found, and `muse`/`hc` run by the path `whichCli` finds (PATH, then
`~/.local/bin`). `other` is
settled as Copilot's `user_exit` is. `muse plugins validate` accepts the bundle install writes.
Not checked yet: a real reboot with a Muse session open.

## How it behaves

- A hook acts only for the agent in its terminal's foreground: walking up from the hook's
  process must reach the foreground pid, and the agent processes on the way (`claude`, or
  `codex` as the first or second word) must be next to each other. An agent and its
  wrapper are one agent (npm's `node …/bin/codex` running the native `codex`, a launcher
  with another name). Agent, shell, agent is a tool call: a `claude -p` an agent runs
  inherits `HC_TERMINAL_ID`, but its hooks record nothing.
- A one-shot run in the foreground (`claude -p`/`--print`, `codex exec`/`e`, `pi -p`,
  `pi --mode json|rpc`, `pi --no-session`, `omp -p`/`--print`, `omp --mode json|rpc|rpc-ui`,
  `omp --no-session`, `omp --export…`, `droid exec`, `cursor-agent -p`/`--print`,
  `copilot -p`/`--prompt`/`--acp`/`--connect` and its subcommands such as `copilot login`)
  records nothing: it fires `SessionStart` and
  ends with reason `other`, so it would replace the interactive session on record and be
  resumed after the next restart.
- pi's extension acts only when `HC_TERMINAL_ID` is set, in pi's `tui` mode, for a session
  with a file. It sends `SessionStart` at every `session_start` (startup, `/new`,
  `/resume`, `/fork`, reload), with pi's command line as `argv` (pi renames its process
  `pi`). At `session_shutdown` it sends `SessionEnd` with reason `prompt_input_exit` only
  for `quit` without a SIGTERM or SIGHUP; a signal, or a session replaced in the same
  process, sends nothing, which keeps the record like Claude Code's `other`. It imports
  `../lib/extension.js` from its own real path, which finds the engine as
  `../revive.mjs` from there, so the extension must be linked, not copied away from the
  mod. It listens for SIGTERM and SIGHUP from its first `session_start` to the
  `session_shutdown`, once however often a session starts. The hook gives up after 10
  seconds, and a hook that fails or can't start `node` is dropped without holding up the
  next one.
- omp's extension (checked against omp 18.16.0) works like pi's, through the same
  `lib/extension.js`, and runs `revive.mjs hook --agent omp`. It differs in two ways.
  omp's `session_shutdown` carries no reason: the extension listens for SIGTERM and
  SIGHUP itself and sends `SessionEnd` with reason `prompt_input_exit` only when neither
  came first (a person's `/exit`, Ctrl+C or Ctrl+D); a reboot, a core restart or a
  closed terminal sends nothing and keeps the record. `/new`, `/resume` and `/fork`
  switch sessions in the same process and report `session_switch`, which is sent as a
  `SessionStart`. omp loads extensions only when it starts, not at a reload.
- Config folders: the hook records the names, never the values, of the agent's
  config-folder variables set in its environment (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`,
  pi's `PI_CODING_AGENT_DIR` and `PI_CODING_AGENT_SESSION_DIR`, omp's
  `PI_CODING_AGENT_DIR`), and `--session-dir` when pi or omp ran with it, as
  `revive.needs`. Resume and fork run the agent with the shell's own environment and no
  variables of their own; the transcript check looks only in this process's folder. A
  session with needs resumes by itself only when the resuming shell sets each variable
  on its own, and never when it ran with `--session-dir`.
- The folder a record names is used only as the person's own: `cd` goes to its real
  path (links resolved), and only when it is an existing folder that belongs to this
  user and that others can't write to. Otherwise the record's folder is refused.
- `adopt` writes the labels a `SessionStart` would have for a running Claude Code session
  nobody recorded (one started before Revive was installed), from the agent's own process
  only: the id from its own `sessions/<pid>.json` in this user's Claude folder (as `list`
  finds it), through `validId`; the flags from its live command line, through the carry
  list; the folder it started in, from its transcript, which must pass the check above. A
  label is only asked whether a record exists: nothing in one can make adopt write
  anything, it grants nothing new, and what it writes is read back like a hook's record.
- For Grok, `adopt` gets the session id from the `active_sessions.json` entry for its
  process and uses the running process's folder. For Codex, it uses the same Core
  or prompt match as `list`. Droid's and Cursor's newest session files are used only for display.
- `adopt` skips a terminal with a record, another machine's, a one-shot run, a session it
  can't find, one already on record in another terminal or found in two (it would come
  back in two panes), and one whose folder it can't tell or that fails the check.
- The folder is the one the session started in, which its hook records and `--resume`
  needs: `sessions/<pid>.json` and the terminal hold the folder it is in now, which can
  move. It is the `cwd` of the first entry in its transcript that has one, and must be
  the folder the transcript is filed under (`projects/<folder, every non-alphanumeric a
  dash>/`; past 200 characters, Claude Code keeps the first 200 and adds a dash and a hash
  of the folder, and `claudeProject` does the same). It is never taken from that name,
  which can't be turned back into a path (`/a/my-proj` and `/a/my/proj` are both
  `-a-my-proj`). A session with no transcript has
  no message yet, so nothing to resume, and is skipped.
- `adopt` records `CLAUDE_CONFIG_DIR` as a need (by name) when it is set in its own
  environment: the session was found in the folder it names, so the agent ran with it.
  `--dry-run` prints the `hc label` it would run and writes nothing.
- The agent is known by the command line the hook sent (pi, omp), then the foreground command
  line, then the agent process the hook came from, then the hook's `--agent`, then the
  payload (its transcript path, Cursor's `cursor_version`), and only then the terminal's
  last OSC report, which may still be a previous agent's. A bare `agent` on a command
  line is no agent: Cursor's only under a path that says Cursor, or by its report. A running agent
  behind a wrapper is recognized by its report while something other than the shell is
  in the foreground.
- `SessionStart` for the remembered session id (a resume, a compaction) keeps its
  `resumed` mark and `at`; a new session id starts without.
- `SessionEnd` with a session id other than the remembered one is ignored.
- `SessionEnd` with reason `clear` or `resume` does nothing: the same process starts
  another session right away and its `SessionStart` records it; clearing could race it.
- `SessionEnd` with reason `other` (a signal) leaves the record. Any other reason
  (`prompt_input_exit` for `/exit` and Ctrl+C, `logout`, …) forgets it. Codex and Droid
  follow these. Cursor: `completed` and `user_close` forget it, any other reason keeps it.
- Hook payloads are read the same for every agent: the event with its first letter
  capitalized (Cursor's `sessionStart`), the id from `session_id` or else
  `conversation_id`, the folder from `cwd` or else `workspace_roots[0]`.
- The shell block asks `${REVIVE_HC:-hc}` for the terminal and starts node only when its
  answer has a `revive.session` label and the shell's parent is not a shell that ran the
  block (`REVIVE_SHELL`, which the block exports as its `$$`). A shell started by hand
  inside the terminal's costs one `hc get`.
- `check` resumes only when all hold: it runs in the terminal's own shell (`$$` is the
  terminal's pid, or the walk up from `$$` reaches it without passing another shell or
  `REVIVE_SHELL`: the child of a pty wrapper such as Kiro CLI's), the terminal's program is not the remembered one (another pid, or the
  same pid with another start time), automatic resume is on, the agent and the id are
  valid, the last resume did not fail (`revive.failed` is unset), the folder passed its
  check, every need is met (each variable set in the shell, never `--session-dir`), and
  (for Claude Code, pi and omp) the session's transcript exists. Without a transcript the
  record is dropped. A failed resume is not retried at every restart; **Resume** in the
  dialog still tries it.
- When only the folder or an unmet need stops it, `check` says so once (`↻ Revive` in
  bold yellow, then `  not resuming Claude Code session 9e458eb4: it was started with
  CLAUDE_CONFIG_DIR.` and, dim, ` Resume it by hand from the Revive dialog.`), and marks the terminal
  `revive.failed`, so the next shell stays quiet.
- **Resume** in the dialog refuses a record whose folder failed the check, and names the
  folder (*Won't resume: its folder ~/w is missing, not yours, or writable by others.*).
  It refuses a record with needs too, keeps the record, and names them with the command
  to copy (*Won't resume here: it ran with CODEX_HOME, which Revive doesn't carry. Set it
  and run: cd -- … && codex resume <id>*). Nothing is typed into the terminal in either
  case. Fork is disabled for both, and so is the dialog's Resume button: the card shows
  the same reason before a click, and for needs the command with a **Copy command**
  button. `unresumable(rec)` in `lib/core.js` is the one test both use.
- On POSIX, read the Core 0.1.23 `terminals.json` beside the default socket once
  per inventory when needed. `REVIVE_HC_SOCKET` overrides the default socket
  path. Skip Core discovery if that path is relative, if a nonempty
  `HC_SESSION` differs from `default`, or if either `HC_TERMINAL_SOCKET`
  or `HC_SOCKET` is nonempty and differs from the selected path.
  Require private ownership, a matching live kept
  terminal and process, an active OSC 7577 `codex resume <uuid>` record and a
  local rollout with a message in the verified folder. Core and worktree
  conversation checks skip symlinked rollout files, including those under
  a custom `CODEX_HOME`. Use only the session ID
  and verified folder. Never replay Core's command or expose its token. A
  current hook wins. Unavailable or mismatched state leaves existing discovery
  in place. With `REVIVE_DEBUG=1`, report one fixed rejection reason on
  stderr without including Core data. Recheck the live session before opening a fork.
- For agents recorded by hooks, `list` checks the transcript for the focused terminal, the one
  whose card offers Fork. pi's and omp's is the recorded session file. For Claude Code it
  says `forkable: false` only when it is sure: the agent's `sessions/<pid>.json` is in
  this process's folder. Otherwise it says `null` and the fork is let through, since an
  agent started with a `CLAUDE_CONFIG_DIR` the app doesn't have keeps its transcripts
  elsewhere. A folder or variable named in a label is never taken as proof.
- For a running Claude Code session nobody recorded, `list` also says `rememberable`:
  true when `adopt` can tell the folder it started in, false with `rememberWhy` when it
  can't. Codex and Grok also support **Remember** when identified. The
  dialog's **Remember** runs `adopt T`, which checks everything again.
- `check` marks the terminal (`shell`, `since`, `resumed`) before printing, so a second
  shell can't resume the same session again.
- Core 0.1.23 loads shell profiles before its OSC 7577 `hc __resume` helper. `check`
  reads the shell's real process argv (`hc get` projects its ordinary shell) and leaves
  that startup and the labels alone. This prevents a second resume, including one
  launched synchronously by a PowerShell profile. Revive's Auto and flag filtering
  control its own resumes, not core's native restore.
- In Herdr 0.1.19 WSL mode, `exec` runs in Linux while `appHome()` stays on Windows.
  The dialog resolves its engine path with `wslpath -u` before invoking Node. Copied
  commands use POSIX syntax; installation configures the guest's agents and shell.
- The shell block runs what `check` printed at the first prompt (zsh: a one-time `precmd`
  hook; bash: `PROMPT_COMMAND`), not while the rc files run. The resume runs with its
  input and output on the terminal's own device (`/dev/$(ps -o tty= -p $$)`), never
  `/dev/tty`: Claude Code's runtime crashes on macOS when its input is that alias.
- The shell block leaves `$?` at 0.
- Session ids must match `[A-Za-z0-9][A-Za-z0-9._:-]{0,127}`; anything else is refused.
  Every word of a command is shell-quoted.
- **Resume** in the dialog sends the command to the terminal with `hc send`, only when its
  foreground is the terminal's own shell, never into another running program.
- Fork opens `terminal.open {argv, folder, place}` with the agent's fork command:
  `claude … --resume <id> --fork-session`, `codex fork … <id>`, `pi … --fork <id>`,
  `omp … --fork <id>`, `droid … --fork <id>`. An agent with no fork (Cursor, Copilot CLI) gets no fork buttons or keys.
  A Claude Code session nobody recorded is forked in the folder it started in, as `adopt`
  finds it, or the one it is in now when that can't be told.
- **Fork into Worktree** (`W`) is gated on live Herdr verification for each agent.
  `list --worktree` reports eligibility and reads the preview or saved request.
  `worktree-create` rechecks the source, commit, and staged, unstaged and
  untracked status. It journals the approved request by local socket and
  terminal before reserving a unique destination and using `git worktree add -b`.
  It records a possible launch before handing the command to the UI. The UI
  polls `worktree-status` for an independent Codex rollout with the original ID
  as parent. The Codex command uses `--cd` and `--no-daemon` with existing fork
  flags. After a standalone update, an OS-confirmed running binary from the same
  installation under `$CODEX_HOME/packages/standalone/releases` (default
  `~/.codex/packages/standalone/releases`) can satisfy the exact version
  check. The usual launch requirements still apply. Reopening reconciles the journal with Git and the terminal inventory.
  If the child has exited, a single saved Codex rollout matching the parent
  ID and destination can complete the request without opening another tab.
  The journal records the verified child ID
  and completion. Each subsequent request claims an exclusive successor slot,
  so earlier request IDs remain safe to replay. Review reports Git checkout
  drift separately from agent verification. Partial resources stay available
  for inspection.
- pi's and omp's transcript check is the recorded session file: it exists, or the session never got
  a message. A record without one is let through.
- Install ends by counting the running sessions `adopt` could remember (`adopt
  --dry-run`), and says how many, pointing to `adopt`. It never adopts: it runs on every
  update and from the dialog's **Install**, and changes nothing but its own files.
  Uninstall doesn't count. In a Herdr terminal it asks `hc` only while that terminal's
  herdr-core answers (an `hc` that finds no core starts one); elsewhere (the dialog's
  **Install**) as `list` does. A failure is a warning; the install still succeeds.
- `doctor` adds the same count as `unremembered`, or null when `hc` wasn't asked or
  failed. The dialog's setup (`list --setup`) leaves it out: the dialog lists the
  sessions itself.
- Install writes an agent's hooks only into the file it reads now, and takes Revive's
  out of every other file it may be in (Droid's `settings.json` once a `hooks.json`
  exists). The shell block works the same way: one file per shell, and a bash block an
  older install left in another bash file (`.bash_profile`, `.bash_login`, `.profile`,
  `.bashrc`) is taken out when bash's is written. A file without Revive in it is never
  rewritten by install or uninstall.
- Hooks never fail an agent: every error is swallowed and the exit code is 0.
- Under `herdr-app check` (Herdr's `checking()`, 0.1.16 and later), render home,
  the snapshot list, naming and detail panels, and the worktree preview with
  sample data. Skip the engine, refresh timer and update check. Access
  `checking` through the `herdr` module so older versions without that
  export can still load the mod.

### Windows

- The process table is `Get-CimInstance Win32_Process` (pid, parent, `CreationDate` in
  UTC, command line), from one PowerShell call (`pwsh` if installed, else
  `powershell`; `-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand`,
  15 second limit). Command lines are split by `CommandLineToArgvW`'s rules
  (`splitCommandLine`). Program names are compared without their folder, case or
  `.exe`/`.cmd`/`.bat`/`.com`/`.ps1`, but only for a Windows path or one with such an
  extension: a POSIX name keeps its case.
- `pwsh`, `powershell` and `cmd` are shells. Claude Code runs its hooks through Git
  Bash, so the walk from a hook passes `bash` twice before `claude.exe`; that is a wrapper,
  not agent, shell, agent.
- The folder check: the folder must exist and its ACL (`Get-Acl`) must name as owner this
  user, Administrators (`S-1-5-32-544`) or SYSTEM (`S-1-5-18`), with no Allow rule giving
  Everyone (`S-1-1-0`) or Anonymous Logon (`S-1-5-7`) the right to write, append, change
  permissions or take ownership (mask `0x500C0006`, generic write and full control
  included). Authenticated Users with Modify is not refused: Windows gives it on every folder
  made outside the profile. That is looser than the POSIX rule (other people who sign in to
  the machine can change such a folder's files), and the README says so. One PowerShell
  call answers for every folder a `list` needs.
- The shell block (`pwshBlock`) is ASCII only, so Windows PowerShell 5.1 reads it in any
  code page, and runs in both PowerShells. It does what the zsh and bash blocks do: one
  `hc get`, the `REVIVE_SHELL` parent check (through `Win32_Process`), then `check --shell
  $PID --dialect pwsh`, read as UTF-8 and run with `Invoke-Expression`, inside
  `try`/`catch` so a broken check never breaks the shell. It runs at once, not at the
  first prompt: PowerShell has no prompt theme that holds output while it starts, and the
  profile is the last thing before the prompt.
- `check --dialect pwsh` prints a script block: the notes, `Set-Location -LiteralPath`
  (a missing folder prints *not resuming … its folder is gone.* and stops), `REVIVE_RESUME`
  set while the agent runs, then `& <agent> <flags>` and the 15-second failure mark through
  `& node <engine> failed`. Every word is a single-quoted PowerShell string (`psQuote`), with
  `'` and the curly quotes `‘ ’ ‚ ‛` doubled, since PowerShell takes those as quotes too.
  Only plain words stay bare, and a word that starts with `-` only when it is a flag name
  (`--model`, `-m`): both PowerShells pass `-m.x`, `-Dfoo.bar=1` or `-v1.2` to a native
  program split at the `.`.
- Copilot CLI runs an entry's `powershell` command on Windows and never its `bash` one
  (checked with copilot 1.0.112), so install writes both there: `node '<engine>' hook --agent
  copilot`, the engine single-quoted. The `settle` process a `user_exit` starts is spawned
  with `windowsHide`, so no console window opens at `/exit`.
- The dialog's **Resume** sends the PowerShell form when the terminal's shell is
  PowerShell (`Set-Location -LiteralPath '…'; & agent …`), and **Copy command** gives it
  on Windows.
- A foreground pid Herdr still reports but the process table no longer has is gone:
  Herdr can lag a second behind a killed agent.
- Install writes the profile for the PowerShell asked (`$PROFILE.CurrentUserCurrentHost`,
  asked of that PowerShell, since Documents may be redirected). A byte-order mark is kept
  as it was; a new Windows PowerShell 5.1 profile with non-ASCII text gets one. `doctor`
  reports `executionPolicy`, and install warns when it is `Restricted` or `AllSigned`.
- pi's and omp's extension is a file with a marker comment and `export { default } from
  "<file URL of mods/revive/pi/revive.ts>"`, so `../lib/extension.js` is still found from
  the real path. Uninstall removes it only when its content is exactly that.

OpenCode (this copy), checked by hand with opencode 2.3.2 on macOS. OpenCode 2.x runs its
server plugins in a background service (`opencode serve --service`), outside the terminal,
without `HC_TERMINAL_ID`; only its TUI runs in the terminal, so Revive's is a TUI plugin.
It exports `{ id: "herdr-revive", setup, tui }`: 2.x calls `setup(api)` (the route from
`api.ui.router.current()`, `{ type: "session", sessionID }`; sessions from
`api.data.session.get(id)`; the returned function on dispose), 1.x calls `tui(api)` (`api.route.current`,
`{ name: "session", params: { sessionID } }`; `api.state.session.get(id)`;
`api.lifecycle.onDispose`), as Herdr's own OpenCode plugin does. Only the first entry point
loaded runs. Every 500 ms it reads the shown session and walks `parentID` up to the top of
its family (a sub-agent's session records its parent's); when that changes it sends
`SessionStart` with `session_id` and `cwd` (the session's `directory`, else the TUI's
folder) to `revive.mjs hook --agent opencode`. Leaving a session for the home screen keeps
it on record. On dispose it sends `SessionEnd` with reason `exit`. Every hook waits for the
engine (`spawnSync`, 5 seconds, about 0.1 s in practice): two starts run at once after a
quick switch could write their labels out of order and leave the earlier session on
record, and the end must come after them, with OpenCode exiting right after it. `exit` is settled like
Copilot's `user_exit`; OpenCode still in the foreground when the settle runs (the plugin
reloaded, or a new one resuming) keeps the session. A crash or kill sends nothing and
keeps it. With the plugin in place: the session was on record within 3 seconds of the
first message; `kill -9` on the terminal's shell came back as `opencode --session <id>` in
4 seconds, with the conversation; `/exit` cleared the record. Not checked: a real reboot,
`hc server restart`, OpenCode 1.x.

## Update check

This copy sets `CHECK = false`: an update from upstream would replace it, OpenCode and all.
The rest of this section is how upstream's check works when on.

- Only the dialog checks, when it opens, and at most once a day: one GET to
  `https://api.github.com/repos/dmazlum/herdr-revive/releases/latest`, with no token and
  nothing about the person, their sessions or their folders. The engine and the hooks
  never touch the network.
- The result is kept in Herdr's shared state under `revive.update` (`checked`, `latest:
  {tag, url}`, `dismissed`, `off`, `repo`), so it lasts across restarts and every copy of
  the dialog sees it. Nothing is saved before asking: Herdr may make a view and drop it
  at once, and a request cut short with it must not count as asked (two dialogs open
  together may both ask, once a day). The request has 15 seconds (Herdr's `cx.timer`),
  then counts as failed. A result saved for another repository counts as never checked;
  `off` holds for any.
- A release is offered when its tag (`v1.2.3`) is newer than `VERSION` in
  `lib/update.js`, which must equal `package.json`'s and `mod.json`'s version (a test
  checks it). A tag of another shape offers nothing until the next day's check; a
  failed request or no network offers nothing and is tried again an hour later. A saved
  check time in the future (a clock that was wrong) counts as long ago.
- **What changed** opens the release's page only if it is on
  `https://github.com/dmazlum/herdr-revive/`; otherwise the releases page.
- **Later** hides that release until a newer one; **Stop checking** sets `off` for
  good. `CHECK = false` in `lib/update.js` turns it off before it ever asks (an update
  puts it back).
- A release bumps the version in `package.json`, `mods/revive/mod.json` and
  `mods/revive/lib/update.js`, and is tagged `v<version>`.

## Settings

| Setting | Effect |
| --- | --- |
| `REVIVE_AUTO=0` | Shells with it set never resume automatically |
| `REVIVE_DEBUG=1` | The shell block says why it did or didn't resume, on stderr |
| `REVIVE_HC` | The `hc` binary the engine and the shell block use (default: `hc` on PATH) |
| `REVIVE_TTY` | The device the resume runs on, instead of the terminal's (for tests) |
| `REVIVE_SETTLE_MS` | How long Copilot CLI's `user_exit` waits before checking whether the terminal outlived it (default 1500) |
| `REVIVE_PS` | Windows: the PowerShell the engine runs its queries with (default: `pwsh` if on PATH, else `powershell`) |
| `REVIVE_PWSH_PROFILE`, `REVIVE_POWERSHELL_PROFILE` | Windows: the profile install writes for each PowerShell, instead of the one it names (for tests: a PowerShell finds Documents from Windows, not from `USERPROFILE`) |
| `OPENCODE_CONFIG_DIR`, `XDG_CONFIG_HOME` | Where install puts OpenCode's plugin (`<dir>/herdr-revive/`, `<dir>/cli.json`, `<dir>/tui.jsonc`), as OpenCode reads them |
| `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `PI_CODING_AGENT_DIR`, `ZDOTDIR` | Honored when finding the files to install into; a session's own `CLAUDE_CONFIG_DIR`/`CODEX_HOME`/`PI_CODING_AGENT_DIR`/`PI_CODING_AGENT_SESSION_DIR` is recorded by name only, as a need. Without `ZDOTDIR` in the environment, `zsh -c` is asked for it (it reads `~/.zshenv`). omp, Droid and Cursor: always `~/.omp/agent`, `~/.factory` and `~/.cursor`. Copilot CLI: `COPILOT_HOME`, else `~/.copilot`; a session's own `COPILOT_HOME` is a need |

Install writes through symlinks to the file they point at, keeps each file's permissions,
and copies the original to `<file>.revive-backup` only the first time. A settings file
whose Revive hooks are already right (the same command and timeout) is not written, even
when another tool reformatted it or added its own groups after Revive's: other tools (Herdr's
own Codex integration among them) rewrite `~/.codex/hooks.json` too. Each hook has a
10 second timeout, except Codex's `SessionEnd`, which gets 3: Codex clamps it to 3 and
warns at every start about anything longer.

<<<<<<< ours
## Watch out

- The engine runs with the person's `node`, from hooks, the shell block and the dialog; an
  agent's hooks only record, never start anything.
- A carried flag comes back after a reboot with nobody watching: approval and sandbox
  bypasses are left out of an automatic resume (each agent's `unattended`), and flags that
  load code, instructions or other folders are never carried (*Never carried, and why*).
- Install edits other programs' config files (Claude Code's settings, Codex's hooks, the
  shell rc file, OpenCode's `cli.json` and `tui.jsonc`): it writes only its own entries,
  backs a file up once as `<file>.revive-backup`, and uninstall takes out only its own.
- Codex asks to trust new hooks at its next start; pi, omp and OpenCode load their
  extension or plugin only when they start.
- OpenCode's server plugins don't run in the terminal (2.x's background service); its
  plugin must be a TUI plugin, and `hc send` text reaches OpenCode as a message, not as a
  command: test `/exit` with `hc keys`.
- An upstream update replaces this copy; merge upstream into it by hand.

## Done when

- `herdr-app check mods/revive` passes, and `node --test test/*.test.js` passes in this folder.
- `node mods/revive/revive.mjs install` then `doctor` shows `true` for every agent that is
  installed, OpenCode included.
- An agent started in a Herdr terminal gets `revive.agent` and `revive.session` labels
  (`hc get <t> --json`) after its first message.
- `kill -9` on that terminal's shell: herdr-core gives it a fresh shell and the agent comes
  back with `… --resume <id>` (OpenCode: `opencode --session <id>`) and its conversation.
- Ending the agent normally (`/exit`) clears the labels, and a new shell starts nothing.
- `cmd-shift-r` opens the dialog, which lists the remembered sessions.
=======

## Recovery dashboard

**Recovery** opens a local inventory with status filters and counts. It polls on
the same interval as the main dialog. **Esc** cancels a confirmation or returns
to the main dialog. The list stays fixed during confirmation and execution.

- `recovery` lists remembered records on live local terminals and verified
  Core sessions as **Running** with only **Focus**. A running session takes precedence
  over older failure labels. Show a different, older record on that terminal
  under **Saved** with **Focus** and the active Codex ID. Explain that new
  snapshots capture the active session. Busy terminals, custom environments and unverified
  folders have an explanation and no retry button.
- For pi and omp, check the recorded transcript path when available. For Claude
  Code, Copilot, Droid, Cursor and Codex UUIDs, check the local store layout.
  Other selectors are resolved by the agent. A failed inventory or directory
  read must never authorize cleanup.
- `recovery resume T KEY` and `recovery forget T KEY` take a fingerprint of the
  displayed terminal and record. Recheck the action and fingerprint before
  delivery. Resume targets the existing shell and keeps the manual flags.
  Forget writes the session-specific marker used by `forget`.
- Group actions operate on the confirmed rows in order and report each failure
  separately. Skip duplicate resume requests within a batch. Require individual
  confirmation for omp Continue and flags omitted by automatic resume.

## Session snapshots

The Revive dialog's **Snapshots** view is available even with an empty terminal list.
Choose **New snapshot** to enter a name and review the current sessions.
**Save snapshot** then captures remembered local records using the same live terminal
inventory as `list`. A verified live Core session takes the terminal's snapshot
slot while an older remembered session stays in Recovery. Other discovered
sessions enter a snapshot only after **Remember**.
The snapshot commands are separate from hooks, shell startup, Resume, and Fork.

Keep the Revive header above each snapshot view. **View** opens the saved
sessions and **Restore snapshot** reports each result on its row. **Refresh**
(`R`) reloads the list or the open snapshot. Disable refresh during an action
or deletion prompt and leave typing alone in the name field. Keep **Cancel**
and **Delete** beside the selected list entry or under the fixed detail title.
**Esc** cancels the prompt first, then returns to the list and finally to home.

- `snapshot-save NAME`, `snapshot-list`, `snapshot-show ID`, and `snapshot-delete ID`
  operate on versioned JSON under `$XDG_STATE_HOME/herdr-revive/snapshots` (default
  `~/.local/state/herdr-revive/snapshots`). Relative XDG paths use that default.
  Random UUIDs name individual files. Writes
  use a private temporary file and atomic rename. POSIX snapshots and their directory
  use modes 0600 and 0700. Parent directories must protect their children from
  replacement by other users. On native Windows, the snapshot directory, signing key,
  and snapshot files restrict ownership and access to the current user and
  trusted Windows system principals. Revive also checks the parent
  path for ACLs that would allow other users to replace part of it.
- The file includes the name, creation time and session rows. Each row contains
  validated identity, folder, allowlisted options, optional terminal/workspace and
  Git context, and an eligibility reason. Git context is captured with read-only
  commands in the vetted folder, including the worktree root and branch or detached
  HEAD. Restore issues no Git commands.
- A per-installation local key authenticates the file so that hand edits to launch
  metadata fail validation. The signing key and files belong together in the local
  state directory. A damaged file appears separately in the list and can be deleted.
  Deleting a snapshot removes only the selected JSON file.
- `snapshot-prepare ID INDEX` rereads the file and checks the agent's exact local
  session evidence, the canonical folder and its ownership, CLI availability, and
  the live inventory before the dialog requests `terminal.open {argv, folder, place: "tab"}`.
  Restores reuse the recorded session ID. Session options are rebuilt from a dedicated
  allowlist of exact model identifiers for each agent, effort levels, and supported
  restrictive switches. Unrecognized model identifiers are omitted.
  The saved data has no transcript path or text, environment values, shell command,
  permission override, or omp continuation flag.
- Duplicate identities, running sessions, and pending open requests are skipped.
  The dialog adds `--reserve` to claim a private per-session ticket before the
  inventory check. Until submission completes, a second dialog can see that
  the request is pending but cannot clear it. The engine owns the ticket during
  preparation. When checks finish, the dialog has 30 seconds to submit the
  synchronous terminal.open call. A delayed dialog must recheck. A lost dialog
  leaves a manually clearable ticket after that window. The dialog calls
  `snapshot-can-submit ID INDEX TOKEN` to revalidate the file, folder, session,
  inventory and token. Only the fresh arguments are sent to terminal.open. Sessions
  started with pi or omp recording extensions disabled are ineligible.
  The submitting dialog runs
  `snapshot-ack AGENT SESSION TOKEN` after the host accepts the request.
  The recording hook releases it after labeling the new terminal.
  Rejected requests use `snapshot-release AGENT SESSION TOKEN` with the reservation
  returned by preparation. This releases the matching ticket even if the snapshot
  has been deleted. A per-session lock serializes acquisition and release. An outstanding request never expires automatically. If startup failed, **Clear pending request** releases only the
  token shown in the dialog. The recording hook also clears pending state.
  A crashed lock owner is detected by PID on the next request.
  Each retry checks live agents. Current Claude process records and fresh
  session hooks take precedence over startup arguments. Claude and Codex resumes selected by name or without a thread
  UUID use the recorded or discovered live identity. Claude and Grok fork
  launches use that identity too, since their resume selector names the parent.
  The dialog reports open errors per session and labels an acknowledged request
  as unconfirmed until the session is visible.

### Verifying a worktree fork

Tested on macOS 15.8.3 with zsh, Herdr Core 0.1.23 and Codex CLI 0.177.3.
In an isolated Core session, start Codex in a tracked subdirectory of a
temporary repository. Give it a unique marker in conversation only. Keep it
open. Run the worktree preview and creation commands and launch the returned
argument vector in a second Core terminal at the returned folder. Ask the
fork to repeat the marker without tools. Send a different follow-up to each
terminal, then compare the session metadata and subsequent messages.

The real fork recalled the marker, had a distinct ID linked to its source,
and ran in the expected worktree subdirectory. Each conversation recorded
only its own follow-up. A second test using the engine-generated launch
arguments also recalled the marker. The engine verified the new ID after
the first message. The source kept its staged, unstaged and untracked files.
Some local Codex hooks exited with code 127, but both Revive records were
present. The mod passed `herdr-app check mods/revive`. A desktop click-through,
Linux, native Windows and WSL remain untested.

The worktree capability remains disabled for the following agents. The
commands are Revive's existing fork commands to exercise in an isolated Herdr
session once the prerequisites are available. Use the marker, destination,
new session ID and independent follow-ups described above for each agent.

| Agent | Fork command to test from the destination | Live verification in the repair environment |
| --- | --- | --- |
| Claude Code | `claude --resume <id> --fork-session` | CLI 2.1.332 was present. `claude auth status` reported `loggedIn: false` and `authMethod: none`, so a live source conversation and recall test could not run. |
| Pi | `pi --fork <id>` | `pi` was unavailable on PATH. |
| omp | `omp --fork <id>` | `omp` was unavailable on PATH. |
| Droid | `droid --fork <id>` | `droid` was unavailable on PATH. |
| Grok | `grok --resume <id> --fork-session` | `grok` was unavailable on PATH. |

The Claude Code fixture only covers disabled UI eligibility.
>>>>>>> theirs
