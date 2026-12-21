# Managing sessions

[README](../README.md) · [Shortcuts](setup.md#keyboard-shortcuts) · [Recovery](#recovery-dashboard) · [Snapshots](#session-snapshots) · [Forks](#fork-a-conversation) · [Reboot messages](#reboot-messages) · [Launch options](#what-comes-back) · [How it works](#how-it-works)

## Automatic resume

Revive remembers agent sessions in local Herdr terminals. After a reboot or
core restart, the new shell resumes the conversation in the original folder.
A shell you start inside another shell skips automatic resume. Most agents
clear their record on a normal exit. See [agent-specific limits](agents.md#limits).

Turn off **Auto** for one terminal or set `REVIVE_AUTO=0` in your shell before
the Revive startup block runs. If the agent crashes while its shell stays
open, use **Resume** in the dialog.

For omp, **Continue** can also restart unfinished turns and subagents. It is
off by default. Read [how omp handles interrupted tool calls](agents.md#pi-and-omp)
before enabling it.

### How Herdr's own restore works

The original `herdr` restores agent panes itself. Since
[herdr-core 0.1.23](https://github.com/herdrdev/herdr-core/blob/v0.1.23/CHANGELOG.md),
the desktop app can also restore programs that report an OSC 7577 resume
command, including pi, in kept terminals. Revive leaves those launches to
Herdr. Its **Auto** switch, `REVIVE_AUTO=0` and flag filtering apply only to
sessions that Revive launches.

## Remember an existing session

For a running Claude Code, Codex or Grok session that Revive can identify,
choose **Remember** in the dialog. To review all eligible sessions and then
remember them, run the following commands in order.

```sh
node ~/.config/herdr-app/mods/revive/revive.mjs adopt --dry-run
node ~/.config/herdr-app/mods/revive/revive.mjs adopt
```

A live Codex session marked **Herdr Core** already supports snapshots, forks
and the Recovery dashboard. **Remember** saves it on the terminal for later
recovery. If the terminal already remembers another session, **Remember**
is disabled. The older record stays in Recovery. While the Core session
is active, new snapshots include only that session for this terminal.
Core-identified sessions fork and resume with Codex defaults.
[How Codex identification works](agents.md#codex).

For other agents, start a new session after installation. See
[how Revive finds running agents](agents.md#general).

## Recovery dashboard

Open **Revive → Recovery** to see remembered sessions and live Codex sessions
identified by Herdr Core. Choose a status to filter the list, **Focus** to
inspect a terminal or **R** to refresh.

| Status | What you can do |
| --- | --- |
| Recoverable | **Resume** an interrupted session in its original terminal. |
| Failed | Check the reason. **Retry** a failed resume once the terminal is ready. |
| Missing | Check the saved folder or session file. Restore it and refresh, or **Forget** the record. |
| Running | **Focus** the terminal where the agent is active. |
| Saved | **Focus** the terminal to inspect the Core session occupying it. The earlier record is still saved. |

When several sessions in a group qualify, use the numbered action to review the
list and confirm the batch. Revive sends one resume per conversation in the batch.
Sessions with permission overrides or **Continue** in omp need individual confirmation.
**Resume sent** means the command reached the terminal. Look for **Running** to
confirm startup. Some agents check their own session IDs only when they start.

**Forget** requires confirmation and leaves the terminal, conversation files,
snapshots and Auto and Continue settings intact. If the original terminal is
gone, use a saved snapshot to open a new tab.

## Session snapshots

Open **Revive → Snapshots → New snapshot**, enter a name, review the current
sessions and choose **Save snapshot**. The list shows each snapshot's date and
session count. Choose **View** to see the saved sessions, folders, terminal and
workspace labels, and available Git branch and worktree information. Select the
trash icon and confirm **Delete** to remove a snapshot. In the detail view,
the confirmation stays under the title as you scroll. The original sessions
and terminals stay intact. **Esc** cancels a deletion or goes back one view.
Use **Refresh** (`R`) to reload the list or the open snapshot.

[Snapshot list](../previews/snapshots.png) · [Save a snapshot](../previews/new-snapshot.png) · [Restore results](../previews/snapshot-detail.png) · [Delete from the list](../previews/delete-snapshot.png) · [Delete from details](../previews/delete-snapshot-detail.png)

Choose **Restore snapshot** from a local space to request a new tab for each eligible session in
its saved folder. Revive checks the local agent data and skips sessions that are already
running, missing, or require a custom environment. Each row reports the outcome. An
open request means Revive submitted the request and agent startup is still unconfirmed.
You can retry a rejected open request immediately from any snapshot containing
that session. A pending request blocks repeats until the agent records its session.
If startup failed, choose **Restore snapshot** to see the pending row, then **Clear pending
request** before retrying. Clearing a request does not stop a starting agent.
Restore uses the current Git state of each folder and leaves it untouched.

Snapshots are local and created only when you save them. They include session IDs
and a limited set of launch options, including exact model identifiers recognized
for each agent. Native Windows snapshots require a private local state directory.
Restore depends on the agent's own saved conversation. Conversation history, command
text, credentials, permission overrides, and the original pane layout are excluded. Revive can verify
the default local stores for Claude Code, Codex, pi, omp, Droid, Cursor, and Copilot
CLI. Snapshots accept UUID session IDs and uppercase ULIDs for omp. Unsupported
IDs and agents appear with a reason for skipping them. If another instance of the
same agent has no reliable session ID, Revive skips the restore to avoid duplicates.

## Fork a conversation

Focus the running agent and open Revive. Press `F` to fork to the right,
`D` to fork below or `T` to fork into a new tab. Each conversation has its
own history, but both agents edit files in the same folder. Check
[which agents can fork](agents.md) before you start.

### Fork into Worktree

**Fork into Worktree** is available for local Codex CLI **0.177.3** sessions
with a recorded message. [The macOS test](implementation.md#verifying-a-worktree-fork)
confirmed conversation recall, independent histories and the working directory
in Herdr Core. If a standalone update changes the CLI on your PATH, Revive
can still use the verified build when the operating system confirms it is
running in the source terminal and belongs to the same installation.
Other builds and agents, including Claude Code, remain disabled until verified.

Press **W** to [preview the source branch and commit](../previews/fork-into-worktree.png), destination,
and separate counts of staged, unstaged, and untracked changes. The proposed
branch name is editable. Git uses the confirmed commit and leaves local changes
in the source checkout. The new tab uses the matching subfolder if that
subfolder exists in the commit.

Revive records the approved request before creating the checkout or requesting
a tab. Reopen Revive on the original terminal and use **Review worktree fork**
to inspect the saved branch, path and result after an interruption. When only
a saved request is available, **W** opens that review. Revive
checks the registered checkout and looks for independent Codex session
metadata after a possible tab request. Both the initial result and the review
show the Git checkout and agent verification separately. If Revive cannot
reserve the destination, fix the permissions or path and open a fresh preview.
After a verified fork, use **Fork into Worktree** again for a new request. Replaying
a saved request returns its recorded outcome. Revive retains partial
resources for inspection, including when the tab response was lost.

## Reboot messages

**Reboot messages** in the dialog (`M`, or its entry in the footer, with a dot while the
post-reboot message is on) holds two messages, each with a default you can edit or reset:

1. **Before a reboot.** **Send to all agents** (click it or press `S`, twice) types it into
   every terminal on this computer whose foreground program is an agent's chat, as if you
   had typed it, whether Revive remembers that session or not. One-shot runs such as
   `claude -p` and subcommands such as `codex login` are left alone. Revive also skips
   Claude Code, Codex, Cursor, Copilot and Droid launches with unrecognized leading options. An agent in the
   middle of a turn gets it queued; one Herdr sees waiting on a question is skipped and
   listed, so the Enter doesn't answer it. What goes out is the text as it read when you
   confirmed.
   The default asks agents to move what should survive out of /tmp and to be ready to
   restart their background processes.
2. **After a reboot (off by default).** When enabled, Revive sends this message only
   when it automatically resumes a session after the machine reboots. A core restart
   alone never triggers it. Choosing **Resume** in the dialog always skips the message,
   even after a reboot. Claude Code, Codex, Cursor and Antigravity CLI receive it as
   the first prompt.
   The other agents, an omp **Continue**, PowerShell and a message starting with `-`
   resume without it. Telling a reboot from a core restart is an estimate from the
   machine's uptime, so a large clock correction can read as a reboot.

What you change is kept in `$XDG_STATE_HOME/herdr-revive/messages.json` (by default
`~/.local/state/herdr-revive/`), and only what differs from the defaults. The file must be
readable and writable by you alone, in folders only you (or root) can change, or it is
ignored. `uninstall` leaves it; delete it to forget your messages. The same from a
shell: `revive.mjs messages`, `revive.mjs messages set --post-on on`, `revive.mjs broadcast`.

## What comes back

A resumed session runs unattended after a reboot, and its record is kept in terminal
labels, which any program that can talk to herdr-core can change. So Revive brings back
only what is needed to continue the conversation, and filters the record again when it
reads it back, not only when it writes it.

**Carried.** Revive keeps supported model, permission and sandbox options such as
`--model`, `--permission-mode plan` and Codex's `-s workspace-write`. By default,
the agent waits for input. With [Continue in omp](agents.md#pi-and-omp) enabled,
unfinished work can restart automatically.

**Only when you resume it yourself.** Flags that lift approvals or the sandbox come back
only in a resume you start from the dialog:

| Agent | Left out of an automatic resume |
| --- | --- |
| Claude Code | `--dangerously-skip-permissions`, `--allow-dangerously-skip-permissions`, `--permission-mode` other than `default`, `manual`, `plan` or `dontAsk` |
| Codex | `--dangerously-bypass-approvals-and-sandbox`, `--yolo`, `--approve-for-me`, `-a never`, `-s danger-full-access` |
| Cursor | `-f`/`--force`, `--yolo`, `--sandbox` other than `enabled` |
| Copilot CLI | `--allow-all`/`--yolo`, `--allow-all-tools`, `--allow-all-paths`, `--allow-all-urls`, `--allow-tool`, `--allow-url` |
| Antigravity CLI | `--dangerously-skip-permissions`, `--mode` other than `plan` |
| omp | `--auto-approve`, `--plan-yolo`, `--approval-mode` |
| Droid | `--auto` |
| Grok | `--always-approve`, `--permission-mode` other than `default`, `plan` or `dontAsk`, `--sandbox` other than `strict` |
| Muse | `--approval-mode` other than `untrusted` or `on-request` |
| OpenCode | `--auto` |
| pi | `-a`/`--approve` |

A label can be written by any program that talks to herdr-core, including an agent running
under restricted permissions. A bypass it slipped into a record must not come back
unrestricted after a reboot, with nobody watching. So the resumed pane says what it left
out:

```
↻ Revive  resuming Claude Code session 9e458eb4 · REVIVE_AUTO=0 skips this
  without --dangerously-skip-permissions (only a resume from the Revive dialog keeps it)
```

The original flags stay remembered for a later manual resume from the dialog.
Exiting the agent normally still forgets its session.

**Names, not paths.** Flags that pick something by name are carried only with a plain name:
Codex's and omp's `--profile`, Claude Code's `--agent` (`reviewer`, `my-plugin:reviewer`)
and omp's `--skills` (`commit,review`). A value that looks like a path is dropped.

**Left behind.**
- The first prompt, `--resume` itself, and secrets (`--api-key`, `-H`).
- Anything that makes the agent load code, configuration or instructions it wouldn't load
  otherwise:
  - settings, hooks, extensions, plugins or MCP servers: `--settings`, `--mcp-config`,
    `--plugin-dir`, `-e`/`--extension`, `--hook`, `--config`, `--approve-mcps`
  - extra instructions: `--system-prompt`, `--append-system-prompt`, `--skill`
  - extra folders: `--add-dir`, omp's `--allow-home`, Cursor's `--workspace`
  - Copilot CLI's `--additional-mcp-config`, `--enable-mcp-server`, `--plugin-dir` and
    `--share…`

  A session started with one of these comes back without it.

**Config folders.** The folder an agent loads its settings or sessions from is never taken
from the record. For a session started under another config folder (`CLAUDE_CONFIG_DIR`,
`CODEX_HOME`, `PI_CODING_AGENT_DIR`, …), Revive records only the variable's name, and
resumes the session by itself only when the new shell sets that variable on its own (in
your rc file, say). Claude Code's Code Mode (`CLAUDE_CODE_EXPERIMENTAL_CODE_MODE=1`) is
kept the same way, since a session started in it can be resumed only with Code Mode on;
turned on in `~/.claude/settings.json` instead of the shell, it gets the command to run
rather than coming back by itself. A session started with pi's or omp's `--session-dir`
never resumes by itself. In both cases the shell prints a dim line once, and the dialog shows the command to
run in a shell that has what's missing, with a **Copy command** button. It doesn't type
the command itself, and offers no Resume or Fork for that session.

### Working folder

Revive resolves the original folder's real path and checks it before both automatic
and manual resumes. If the folder is missing or fails the checks, the dialog
identifies it and blocks the resume.

- **macOS and Linux** — You must own the folder. Revive rejects folders writable
  by everyone or by a group, except for your own private group.
- **Windows** — The owner must be you, Administrators or SYSTEM. Revive rejects
  folders writable by Everyone or Anonymous Logon. Other accounts may still have
  write access through groups such as Authenticated Users. On shared machines,
  keep projects under your profile or restrict write access so other users
  cannot change the files your agent will open.

## How it works

Revive stores session records in Herdr terminal labels and needs no persistent
background service. [Antigravity CLI](agents.md#antigravity-cli) uses a temporary
process to detect when the agent exits.

1. **Record.** When an agent starts a session in a Herdr terminal, its `SessionStart` hook
   runs `revive.mjs hook`. pi, omp and OpenCode have no hooks file: Revive's extensions
   for pi and omp, and OpenCode's TUI plugin, run it with the same payload. The session
   id is the hook's `session_id` (Claude Code,
   Codex, Droid, Copilot CLI, pi, omp, OpenCode) or `conversation_id` (Cursor, whose folder comes from
   `workspace_roots`). The hook labels the terminal (`hc label`) with the agent, the
   session id, the folder, the flags worth keeping, and the pid and start time of the
   terminal's program. Only the agent in the terminal's foreground is recorded (with any
   wrapper that launches it): a `claude -p` it runs as a tool is not.
2. **Forget or keep.** When the session ends, `SessionEnd` tells why. You ended it: the
   labels go. A signal ended it (reason `other`): the labels stay, unless whatever sent the
   signal meant it and says so with `revive.mjs forget --session <id>` once the agent is
   gone. Revive stores a forget marker for that session id. The next recorded session
   replaces the record and removes the markers it sees. `/clear` leaves them to
   the new session, which records itself. Droid sends Claude Code's reasons. Cursor's
   `completed` and `user_close` forget the session; anything else (`aborted`, `error`, …)
   keeps it. Copilot CLI's `complete` (a `-p` run) forgets it, and its `user_exit` forgets
   it only if the terminal's shell is still alive a moment later (see
   [Copilot CLI](agents.md#copilot-cli)). OpenCode's TUI plugin sends `prompt_input_exit`
   when the session route is left or the TUI disposes cleanly, and skips it on SIGTERM
   or SIGHUP (see [OpenCode](agents.md#opencode)).
3. **Resume.** After a reboot or a core restart, herdr-core gives the terminal a new shell.
   Its rc file checks, without starting anything, that a session is remembered and that it
   wasn't started by hand from another shell, then asks `revive.mjs check`. The terminal's
   own shell is its program, or the shell a wrapper runs as its child (Kiro CLI's or
   Amazon Q's pty wrapper, `script`). A terminal whose program is
   no longer the remembered one (by pid and start time, since pids start over after a
   reboot) lost its agent, so `check` prints the commands that resume the session. The
   shell runs them at its first prompt, once its rc files are done, and hands the agent
   the terminal device itself, so prompt themes that hold the shell's output while it
   starts (an instant prompt) don't get in the way.
4. **Fail once.** If the agent exits with an error within 15 seconds, the terminal is
   marked as failed and the dialog offers a retry. A failed session is not tried again
   automatically.

### Inspect a terminal

Replace `t3` with your terminal ID to view its Revive labels.

```sh
hc get t3 --json | jq '.labels | with_entries(select(.key | startswith("revive.")))'
```

Run individual commands from the installed mod folder. Replace `SESSION_ID`
with the ID from the terminal labels.

| Command | Effect |
| --- | --- |
| `hc label t3 revive.auto=off` | Disable automatic resume for this terminal. |
| `node revive.mjs forget t3 --session SESSION_ID` | Forget a session you deliberately stopped. |
| `node revive.mjs restore t3 on` | Enable [Continue for omp](agents.md#pi-and-omp). |
| `REVIVE_DEBUG=1 zsh` | Show why the shell resumed or skipped a session. |
