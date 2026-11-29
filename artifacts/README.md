# Artifacts

A hub in Herdr for what your agents publish with `herdr-artifact`. It lists every artifact with
its status and open comments, shows each one's versions and comment threads, and opens the
browser review page, where the artifact is rendered and you pin comments on it. The mod does not
render artifacts itself: a mod can't show a web page.

![Artifacts](preview.png)

## Install

1. Install the command-line program into `~/.local/bin`:

   ```sh
   curl -fsSL https://raw.githubusercontent.com/jchen0824/herdr-mods/main/artifacts/cli/install.sh | sh
   ```

   It downloads the build for your computer from the latest `herdr-artifact-v*` release and checks
   its checksum. Builds exist for macOS on Apple Silicon and Linux on x86_64 and aarch64; there is
   no Windows build. No release exists until the first tag is pushed
   (`git tag herdr-artifact-v0.1.0 && git push origin herdr-artifact-v0.1.0`). Until then, or on
   another platform, build from source: in a clone of this repository,
   `cd artifacts/cli && just install` (Rust 1.89 or newer). See [cli/README.md](cli/README.md).
   Agents learn it from `herdr-artifact --skill`.
2. Install the mod: `make install MOD=artifacts` from a clone, or copy `mods/artifacts` into
   `~/.config/herdr-app/mods/` and run `herdr-app check ~/.config/herdr-app/mods/artifacts`.
3. Optional: merge `keys.json` into yours to open it with **⌘⇧A** on macOS.

## Open it

- As a dialog: `herdr-app do mod.open --name artifacts` (again closes it), or the key above.
- As a tab: `herdr-app do tab.new --mod artifacts`.
- One artifact directly: `herdr-app do tab.new --mod artifacts --props '{"id":"<artifact-id>"}'`.
- With made-up data, to try it: `--props '{"demo":true}'`. Nothing is saved in demo mode.

## What it does

**Library.** Every artifact: title, kind, version, status, open comment count, who published it
(the agent's name while its terminal runs one, else the terminal's address, else "a person") and
when it last changed. Filters: Needs review (the `ready` status), Working, Changes requested,
Approved, All. An artifact with open comments has an accent border and an "N open" badge. Tick
several and press Review side by side to open them in one review page.

**Artifact.** Title, source, publisher, status and the latest version's note, with Review live,
Request changes and Approve. Below: the comment threads, and the versions with their notes. Each
thread says where it points (pinned on the page or on a label, a quoted line, an element and its
text, and the page it is on), who wrote it, its replies, whether it was sent to the agent, and
whether it is open or resolved and in which version. On a thread: Reply, Resolve or Reopen, and
Send to agent when it hasn't been sent. At the bottom, a comment on the whole artifact is saved
as a note, or saved and sent. When the agent's terminal is gone or no longer runs an agent,
`herdr-artifact send` refuses, and the mod shows its reason: the comment stays saved.

A reply on a thread that was sent to the agent goes to the agent too, as it does from the browser
review page: after saving it, the mod runs `herdr-artifact send`, which types the whole thread
into the agent's terminal. If `send` refuses, the reply stays saved and the mod shows the reason. A
reply on a thread that was never sent is saved as a note.

The mod looks for `herdr-artifact` on the PATH Herdr runs programs with, then in `~/.local/bin`, where the install script and `just install` put it. When it finds neither, it
shows the install command.

## What it does to your machine

- Runs `herdr-artifact` (`list`, `show`, `comment`, `reply`, `resolve`, `reopen`, `status`, `send`,
  each with `--json`). It reads and changes the store only through these commands, never by
  opening its files. `send` types a comment into the publishing agent's terminal.
- Watches `~/.herdr/artifacts` for changes, and asks `herdr-artifact list` again every 30 seconds.
- Review live: if nothing answers on `http://127.0.0.1:7501/api/ping`, it starts the review server
  with `hc run --bg --no-parent --name artifact-serve -- herdr-artifact serve`, which listens on
  `127.0.0.1:7501` until you stop it (`hc kill` that terminal). Then it opens
  `http://127.0.0.1:7501/review/<id>` with `open` on macOS or `xdg-open` elsewhere.
- Reaches no other network address and writes no files of its own.

## Limits

- It reads the default store, `~/.herdr/artifacts`. A store moved with `HERDR_ARTIFACTS_HOME` is
  used only if Herdr's environment sets that variable too, and the folder watch still looks at
  the default folder.
- Review live assumes the review server on port 7501.
- Tried in the app on macOS in demo mode and with an empty real store. Not tried on Linux or
  Windows.
