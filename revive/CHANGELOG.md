# Changelog

What changed in this copy of Revive, newest first. Each entry says what is new in this copy, then gives upstream's release notes for the [herdr-revive](https://github.com/dmazlum/herdr-revive) releases it brought in. Upstream's "Upgrading" sections are left out: this copy is updated with `git pull && make install MOD=revive`, and upstream's update prompt is off here.

When a sync pull request brings in a new upstream release, add its entry at the top.

## 0.14.4 (2026-12-11)

Upstream `beea20c..aa67728`, v0.14.1 to v0.14.4 ([compare](https://github.com/dmazlum/herdr-revive/compare/beea20c88dd102f297cff42a8a41f19580bfc12b...aa677286e2d43c979245a43a8cc51f3d7dad3af5)), in pull request #22.

### This copy

- Nothing new of its own. OpenCode support, the control-character check, the Codex and Muse fixes and the update check being off are unchanged: this copy's diff against upstream is the same as before the sync.
- One conflict, in `mods/revive/lib/update.js`: the version is upstream's 0.14.4 and the update check stays off.
- Checked on macOS with herdr-core 0.1.23 and OpenCode 2.3.2: an OpenCode session killed with `kill -9` on its shell came back once, as `opencode --session <id>`, with its conversation, and `/exit` cleared its record.
- Existing hooks, the shell block and the OpenCode plugin keep working: no `revive.mjs install` run is needed. Restart running oh-my-pi processes so they load the new extension.

### Upstream v0.14.4 (2026-12-03)

[Release](https://github.com/dmazlum/herdr-revive/releases/tag/v0.14.4). Compatibility with Herdr App 0.1.19 and herdr-core 0.1.23.

- **Leave native session recovery to the core.** herdr-core 0.1.23 can restore programs that report an OSC 7577 resume command, including pi. Revive now recognizes that startup and avoids preparing another resume or updating its resume labels while the core's helper is about to run. This also prevents a PowerShell profile from launching a second resume (upstream #94).
- **Run the dialog's engine correctly in WSL mode.** Herdr App 0.1.19 runs mod commands inside the selected Linux distribution, while the mod itself remains in the Windows app folder. Revive converts its engine path with `wslpath` and uses POSIX syntax for commands copied in WSL (upstream #94).

Revive still restores agents without a native resume report and provides the session dialog, manual resume and conversation forks. Revive's Auto setting and unattended flag filtering govern its own resumes; they do not change the core's independent recovery behavior.

For WSL mode, install Node and your agents inside the selected distribution, and run the engine's `install` there with the mod folder's translated Linux path. Regression tests cover native startup recognition on POSIX and PowerShell and WSL engine path handling. Real Windows/WSL reboot validation remains outstanding.

### Upstream v0.14.3 (2026-12-01)

[Release](https://github.com/dmazlum/herdr-revive/releases/tag/v0.14.3). Fix PowerShell profile paths with non-ASCII names.

- On Windows PowerShell 5.1, Revive now discovers the profile path using UTF-8. Japanese Documents folders such as `OneDrive\ドキュメント` are preserved instead of being decoded as a garbled directory name (upstream #92, fixes #91, reported by pr-kzk).
- This fixes `install`, `doctor` and `uninstall` resolving the wrong profile when Documents has a localized name. On affected Windows systems, running `revive.mjs install` again writes the block into the correct profile. Previously created folders with garbled names are not removed automatically.

### Upstream v0.14.2 (2026-11-30)

[Release](https://github.com/dmazlum/herdr-revive/releases/tag/v0.14.2).

- **Resume Claude Code in its original folder.** Revive now remembers the folder a Claude Code session started in, even after the session changes into another repository or additional working directory (upstream #88, by jornetsimon). On a compaction or resume, the hook reads the start folder from the session transcript. If the transcript cannot be read, it keeps the folder already recorded for that session. New sessions without a transcript use the hook's reported folder. This fixes sessions returning in the wrong folder after a restart or reboot.
- **Keep intentionally exited oh-my-pi sessions closed.** An omp session deliberately closed with `/exit`, Ctrl+C or Ctrl+D now stays closed even when its shutdown hook is slow or times out (upstream #90, fixes #86). Revive saves the intentional exit locally and finishes the shutdown handler without waiting for terminal-label cleanup. Automatic recovery, the dialog and manual Resume honor this record, and a delayed cleanup cannot erase a newly started session's labels. The record is scoped to the session, terminal and core. SIGTERM/SIGHUP interruptions, including a core restart, remain recoverable. Explicitly starting or resuming the session in omp clears its exit record.

### Upstream v0.14.1 (2026-11-29)

[Release](https://github.com/dmazlum/herdr-revive/releases/tag/v0.14.1). Safe recovery for dangling extension symlinks.

- When pi's or omp's `herdr-revive.ts` symlink points to a source that has moved or disappeared, `install` now reports the link and its recorded destination, explains why ownership cannot be verified, and provides recovery instructions (upstream #84, fixes #83).
- The link is preserved and the rest of installation continues. Inspect its destination; if you confirm it is a stale Revive link, remove only the symlink and run `revive.mjs install` again. A destination resembling an old Revive checkout is not sufficient proof of ownership for automatic removal.

## 0.14.0 (2026-11-30)

Upstream `d61441d..beea20c`, v0.12.0 to v0.14.0, in pull request #11.

### This copy

- **A hooks-off Codex is not adopted after an in-process switch.** A Codex matched by the prompt on its command line kept matching its first rollout after `/new` or `/clear`, so adopt could record a conversation that was no longer running. A rollout in the same folder started after the start window now finds nothing.
- **Muse's hook skips remote terminals.** A remote terminal with the same foreground pid number could take the local session's labels. Only this computer's terminals are considered now.
- Conflicts resolved: upstream's Antigravity CLI (`agy`) and Muse support sit beside OpenCode support; install and doctor cover both OpenCode and Muse.

### Upstream v0.14.0 (2026-11-28)

[Release](https://github.com/dmazlum/herdr-revive/releases/tag/v0.14.0).

- **Remember unrecorded Codex sessions.** A running Codex session that Revive's hooks did not record can now be remembered with **Remember** in the dialog or `revive.mjs adopt` (upstream #81, by Hon-Lu). It finds the session by its startup prompt, working folder and process start time, including sessions launched with `-c features.hooks=false`. It refuses ambiguous matches and requires an initial prompt on the command line; later `/new` or `/resume` switches are not tracked by this fallback.
- **Scrollable session dialog.** The session list now scrolls within its height limit, keeping the dialog header and footer visible. The height calculation also accounts for the app's zoom (upstream #80, by ok-danylo).

### Upstream v0.12.0 to v0.13.0

- [v0.13.0](https://github.com/dmazlum/herdr-revive/releases/tag/v0.13.0): Antigravity CLI (`agy`) support.
- [v0.12.1](https://github.com/dmazlum/herdr-revive/releases/tag/v0.12.1): Windows: the owner check under PowerShell 5.1, and timeouts at boot.
- [v0.12.0](https://github.com/dmazlum/herdr-revive/releases/tag/v0.12.0): Muse support.

## First copy (2026-11-21)

Upstream commit `d61441d`, in pull request #8.

### This copy

- **OpenCode.** A TUI plugin (`mods/revive/opencode/revive.js`) records the session the TUI shows, and Revive resumes it with `opencode --session <id>`. It has no fork, and `--auto` is left out of automatic resumes.
- **Flag values with control characters are refused**, so a label can't carry escapes into the text a manual Resume pastes.
- **The update check is off**: an upstream release would replace this copy, OpenCode and all.
