# herdr-artifact

Publish a file you made so the person can review it in Herdr: they see it rendered, pin comments on
it and send them to you. Each publish of the same file is a new version of the same artifact.

Use it for things worth looking at: a page, a document, a diagram, an image, a plan. Not for every
file you touch.

## Publish

```sh
herdr-artifact publish site/pricing.html --title "Pricing page" -m "First draft"
```

Prints the artifact id and version. Publishing again after you change the file makes the next
version; unchanged content makes none. `-m` is your note for that version: say what changed.
A new version is `ready` for review. Pass `--status working` while you are still on it.

Only that one file is snapshotted. An HTML page shows best when its CSS and images are inline.

## A page on a dev server

When what you made is a running app, publish its address instead of a file:

```sh
herdr-artifact publish --url http://localhost:5173/pricing --title "Pricing page"
```

Nothing is copied. The person reviews the live page through a local proxy, and hot reload keeps
working, so your edits show up as you save. Only plain `http://` dev servers on this computer.
Publish the same address again, with `-m` and `--resolves`, to say a round of changes is done.
Each publish of an address is a new version.

The person can review several artifacts side by side at
`http://127.0.0.1:7501/review/<id>,<id>`, for example three alternatives of one page. Publish
each alternative as its own file or address.

## Answer comments

Comments reach your terminal with their id (`c_8f2a1b`). Read them all with:

```sh
herdr-artifact show <artifact-id>
```

A pin is a point on the rendered page, as fractions of its width and height, with a label saying
what is there. A quote is text from the file. A pin or an element comment says which page it is on
(`Page: pricing.html`): the published file, a page in the same folder that it links to, or for a
dev server the path and query inside the app. After you act on a comment:

```sh
herdr-artifact publish site/pricing.html -m "Monthly/yearly toggle" --resolves c_8f2a1b
herdr-artifact reply c_8f2a1b "Added a toggle above the cards. Yearly is the default."
```

`--resolves` closes the comment and records which version did it. Reply without resolving when you
have a question or disagree; the person sees it in the thread. `reply --resolve` closes a comment
that needed no new version.

## Element comments

The person reviews an HTML artifact or a live page in their browser and can comment on one
element. Such a comment names it: `Pinned on the element a.btn "Book a demo", 50% across and 50%
down it (selector: body > div > a)`. The pin is the point the person clicked; the element is what
was under it. The selector is how the page found it; the label and text are how you recognize it.
The `Page:` line says which page the element is on. Two pages can have the same selector.

## Who gets comments

Comments go to the artifact's agent: the terminal that first published it, unless the person picked
another running agent on the review page or someone ran `herdr-artifact assign <id> <terminal>`.
`show` and `list` name it as `recipient`. Assign only a terminal that is running an agent; the
command refuses any other. `assign <id> --publisher` goes back to the first publisher.

A comment or reply that starts with a hyphen goes after `--`, so it is not read as an option:
`herdr-artifact reply -- c_8f2a1b "- done, and the spacing too"`.

## Everything

```sh
herdr-artifact list [--status ready]
herdr-artifact show <id>
herdr-artifact publish <file> | --url <http://...> [--title T] [-m NOTE] [--resolves COMMENT]... [--status working|ready]
herdr-artifact comment <id> <body> [--pin X,Y --label L | --quote Q --line N]
herdr-artifact reply <comment> <body> [--resolve]
herdr-artifact resolve <comment> | reopen <comment>
herdr-artifact status <id> working|ready|changes_requested|approved
herdr-artifact send <comment>            # type a comment into the artifact's agent
herdr-artifact assign <id> <terminal> | --publisher   # choose which running agent gets its comments
herdr-artifact serve [--port 7501]       # review pages for the person's browser, this computer only
```

`--json` on any command prints its result as JSON, or `{"error": "..."}` with exit code 1.
The store is `~/.herdr/artifacts` (`HERDR_ARTIFACTS_HOME` moves it): `<id>/artifact.json`,
`<id>/comments.json` and `<id>/v<n>/<file>`.
