# Artifacts

A library and inbox for what agents publish with `herdr-artifact`: every artifact with its status
and open comments, and for each one its versions and comment threads, with reply, resolve, send to
agent and a button that opens the browser review page. The mod never renders an artifact.

![Artifacts](preview.png)

## What you see

The whole mod has the theme's `surface` background and 13px text.

**Library.**
- A header, 24px in from the sides and 22px from the top: "Artifacts" (20px, semibold) and a 12px
  `muted` line, "What your agents published for review. Tick several to review them side by
  side." With artifacts ticked, that line says "N selected", and a Clear button and a primary
  "Review N side by side" button (one ticked: "Review live") appear on the right. Opened as a
  dialog, a Close button is on the right too.
- Filter chips, 28px tall and fully rounded: Needs review, Working, Changes requested, Approved,
  All, each with its count in `dim`. The chosen one has an `accent` border on `selected`; others a
  `border` border on `chrome`. Needs review is chosen first (All in demo mode).
- Rows, 58px tall, 8px apart, newest change first: a 3px `accent` bar (only with open comments),
  an 18px tick box (`accent` with a check mark when ticked), the title (13.5px, medium), the kind
  in a small `chrome` tag, `v<n>` in `dim`, and under them "publisher · 5m ago" in `muted`. On the
  right an `accent` "N open" badge when there are open comments, and a status pill in the status
  colour: Working `working`, Needs review `done`, Changes requested `blocked`, Approved `idle`.
  A row with open comments has an `accent` border on `raised`; others `border` on `surface`.
- Messages in a bordered box in place of the rows: "No artifacts yet" with the two publish commands,
  "herdr-artifact is not installed" with the install script's one-line command first and building from source second, or "Could not read the artifacts" with
  the CLI's error.

**Artifact.**
- A 56px bar on `chrome`: "‹ Artifacts", then the title (14px semibold) with its status pill and,
  under it, "publisher · source" in 11px `dim`. On the right: Review live (primary: `solid` with
  `solid_foreground` text), Request changes, Approve (28px tall, 7px radius, `raised` with an `input`
  border).
- A line with the latest version: `v3`, its age and its note ("No note" in `dim`).
- A notice line when something is running ("Sending…") or finished: errors in `blocked`, with a
  Dismiss button.
- Left, scrolling: "Comments: 2 open, 1 resolved" and the thread cards (12px padding, 10px radius,
  `surface` when open, `chrome` when resolved). A card's first line is the anchor in words, with a
  "Sent to agent" (`done`) or "Not sent" (`dim`) tag and an "Open" (`accent`) or "Resolved in v2"
  (`idle`) tag. Then "author · v1 · 1h ago", the body (13px), replies indented behind a 2px
  border, and small buttons: Reply, Resolve or Reopen, and Send to agent on an open comment that
  wasn't sent from an artifact with a publishing terminal. Reply opens a 2 to 5 row text box with
  Cancel and Save reply.
- At the bottom of the left side, on `chrome`: a 2 to 6 row text box, "Comment on the whole
  artifact", with "Sends to <publisher>" (or "Published by a person: nobody to send to"), Save note
  and Save and send (dimmed with no publishing terminal).
- Right, 260px on `chrome`, scrolling: "Versions (3)" and a card per version, newest first: `v<n>`,
  its age, "resolved N" in `idle` when it resolved comments, and its note. Below 760px wide the
  versions move above the threads.

Anchors in words: none is "On the whole artifact"; a pin is "Pinned on <label>" or "Pinned on the
page"; text is "On the text “quote”, line N" (quotes cut at 80 characters); an element is "On
<label> “text”" or "On an element". A pin or element with a page adds " on <page>". Authors: the
person is "You"; a terminal is "<pane name or program name> (t7)" while `agents()` lists it, else
its address. A publisher with no terminal is "a person".

## How it behaves

- Clicking a row opens the artifact; clicking its tick box only ticks it. "Review N side by side"
  opens `http://127.0.0.1:7501/review/<id>,<id>`.
- Review live: if `GET http://127.0.0.1:7501/api/ping` doesn't answer 200, it runs
  `hc run --bg --no-parent --name artifact-serve -- herdr-artifact serve` and asks again every
  0.2 seconds, 25 times, then opens the page with `open` (macOS) or `xdg-open`.
- Request changes and Approve run `herdr-artifact status <id> changes_requested|approved`.
- Save note runs `comment <id> <body> --author person`. Save and send runs that, then
  `send <comment-id>`; when `send` fails (the terminal is gone or runs no agent) the notice says
  "Saved, not sent: <the CLI's reason>". Send to agent on a thread runs `send <comment-id>`.
- Reply runs `reply <comment-id> <body> --author person`. On a thread whose `sent_to_agent` is
  true it then runs `send <comment-id>`, which types the whole thread into the agent's terminal,
  as the browser review page does; if `send` refuses, the notice says "Reply saved, not sent:
  <the CLI's reason>". On a thread never sent, the reply stays a saved note. Resolve and Reopen
  run `resolve` and `reopen` with the comment id.
- Every command adds `--json`; a `{"error": ...}` answer, a non-zero exit with text, or a program
  that can't start becomes the notice. One action runs at a time.
- After each action, and whenever `~/.herdr/artifacts` changes (`watchFolder`), it runs `list` and,
  on the artifact screen, `show` again. A 30 second timer does the same and restarts the watch,
  which ends when the folder doesn't exist yet.
- Publisher and author names come from `agents()`, so they change as agents start and stop
  without any polling.
- Agent statuses (working, blocked, done, idle) are not shown: the status pills are the
  artifact's own.
- Demo mode (`props: { demo: true }`) shows made-up artifacts and agents from `demo.js`; actions
  only say "Demo mode: nothing is saved." and Review live says which address it would open.

## Built from

- `mods/artifacts/mod.json`: `{ "place": "none", "title": "Artifacts", "overlay": { "kind": "dialog", "width": 0.9, "height": 0.88 } }`,
  so `mod.open {name: "artifacts"}` opens it as a dialog; `tab.new {mod: "artifacts", props}` as a
  tab. Props: `id` opens one artifact; `demo` shows made-up data.
- `main.js`: the view (`View`, `div`, and `v_flex`, `h_flex`, `TextareaState`, `Textarea` from
  `gpui-base`). It uses `props`, `theme`, `agents`, `hc`, `watchFolder`, `checking`,
  `closeOverlay` and `window` from `herdr`.
- `artifacts.js`: no UI. `cli(args)` runs `exec("herdr-artifact", [...args, "--json"])` and turns
  failures into errors with the text to show; `commands` builds each command line; `libraryRows`,
  `counts` and `artifactView` shape `list --json` and `show --json`; `anchorWords`, `authorName`,
  `publisherName` and `ago` are the wording; `reply` saves a reply and sends it
  on a sent thread; `reviewUrl` and `openReview` are Review live.
- `demo.js`: four made-up artifacts in the CLI's JSON shapes, and two made-up agents.
- `keys.json`: `cmd-shift-a` runs `mod.open:artifacts`.
- Programs: `herdr-artifact`, `hc`, `sleep`, `open` or `xdg-open`.

## Watch out

- Read the store only through the CLI. `show --json` gives `first_publisher` (an address or null),
  comments with `sent_to_agent`, authors as `{"kind":"person"}` or
  `{"kind":"terminal","address":"t7"}`, and anchors of kind `pin`, `text` or `element`, the first
  and last with an optional `page`. Comment ids are unique across the store, so reply, resolve,
  reopen and send take the id alone.
- `send` changes the artifact's status to changes requested unless it is working.
- `send` refuses a terminal that is gone or isn't running an agent. Show its error; don't type into
  the terminal another way.
- Text states can't be made in `render`: make both text boxes in `init`.
- `init` runs in `herdr-app check`: return after making the text states when `checking()`.
- Data arrives in a task: call `cx.notify()` after it lands.
- Buttons inside a clickable row stop the mouse down and the click, or the row opens too.
- A `watchFolder` on a folder that doesn't exist rejects; the timer covers it.
- The mod assumes port 7501 and the default store folder.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/artifacts` passes and `herdr-app status` shows no errors.
- `npm test` passes `artifacts/test/artifacts.test.mjs`: the shaping, replies sent only on sent
  threads, every anchor and author kind, the review address for one and several ids, every
  command line, and the errors for a missing program and a failed command.
- With `props: { demo: true }` the library shows four artifacts with two "open" badges and four
  status colours, and the Pricing page shows three threads, one resolved in v2, and three versions.
- With no artifacts, the library shows how an agent publishes one. Without `herdr-artifact`, it
  shows the install command, then how to build it.
- `mod.open {name: "artifacts"}` opens a dialog, and running it again closes it.
