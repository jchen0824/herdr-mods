# Revive implementation notes

[Recipe](../RECIPE.md) · [Session guide](sessions.md) · [Setup](setup.md)

## Reboot messages

- Reboot messages (`lib/messages.js`). The file keeps only what differs from the defaults,
  so a better default in a later release still reaches someone who never edited it. Its
  text goes to agents unattended, so it is held to the snapshot files' rules
  (`privateMode`, `checkParents` in `lib/snapshots.js`): a plain file only the person can
  read and write, in folders no one else can replace it from, and on Windows the same
  ACL check. On POSIX it is opened without following a link and checked by its
  descriptor. Anything else reads as no settings (the defaults, post-reboot message off).
  A relative `XDG_STATE_HOME` or `REVIVE_MESSAGES` is ignored. It is written through a
  fresh private temporary file and a rename.
  Only automatic resumes through `check` can include the post-reboot message.
  Manual **Resume** in the dialog always skips it. Before marking the resume,
  `check` verifies that the switch is on,
  the message isn't blank, and the machine rebooted since the session last ran. Every
  SessionStart, adoption and resume writes the boot it ran in (`revive.boot`,
  `now - os.uptime()`); a boot more than a minute later than that is another boot. So a
  session resumed outside Revive after a reboot, then brought back by a core restart,
  isn't greeted twice. It's an estimate: a clock correction of more than a minute reads
  as a reboot, two boots less than a minute apart as one, and a resume outside Revive
  whose agent runs no SessionStart keeps the older boot. If the uptime can't be read,
  Revive clears the old boot label and skips the greeting on that resume.
  The boot must also be newer than the first recording, latest SessionStart and
  last resume. Without a boot label, Revive uses those timestamps alone.
  A record with no timestamps never gets a message. The greeting goes on the resume's
  command line as the first prompt, always in single quotes (zsh expands a bare `=word`
  or a global alias) (`greet` in `AGENTS`: Claude Code, Codex and Cursor take it as a
  positional prompt, Antigravity CLI as `--prompt-interactive`, checked against their
  `--help`). That is the only way it is given: nothing is typed into a resumed session.
  The other agents, a message starting with `-` (it would read as a flag), an omp
  restore (no prompt there) and PowerShell (its quoting of a native command's arguments
  differs between versions) resume without it.
  `broadcast` types into each terminal on this computer whose foreground process is an
  agent's own chat (`typingAgentKey`: not a word in another program's arguments such as
  `vim claude`, not a status report alone, not a one-shot run such as `claude -p`, not a
  subcommand that isn't the chat such as `codex login` or `claude mcp serve`). Just
  before typing it looks at each terminal again and skips one whose agent process
  changed; hc reads the foreground once more as it types, but a program that takes over
  in between can still get the text, as it could from a person. It runs `hc send` without
  `HC_TERMINAL_ID` (with it, the text arrives as an `<hc from=…>` note), puts the text
  after `--` (a message may start with `-`), allows each send 20 seconds (the dialog's
  engine call has 30 in all; an agent with a half-typed draft is reported as not
  reached), and never uses `--force`: an agent Herdr sees waiting on a question is
  refused rather than answered by the Enter. A prompt Herdr hasn't recognized yet
  isn't covered.

## Windows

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

## Session snapshots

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

## Verifying a worktree fork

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
