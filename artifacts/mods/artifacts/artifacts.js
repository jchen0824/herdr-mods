// Everything the Artifacts mod does without UI: herdr-artifact command lines, shaping their JSON
// for the screens, naming authors and anchors, and the review page's address. The store is read
// and written only through the CLI.
import { exec, home } from "herdr";

export const BIN = "herdr-artifact";
export const ORIGIN = "http://127.0.0.1:7501";
export const INSTALL = "curl -fsSL https://raw.githubusercontent.com/jchen0824/herdr-mods/main/artifacts/cli/install.sh | sh";
export const MISSING = `${BIN} is not installed. Install it into ~/.local/bin with: ${INSTALL}. Or build it from source: in a clone of herdr-mods, run "just install" in artifacts/cli.`;

// The folder the CLI keeps its store in, watched only to know when to ask the CLI again.
export const storeFolder = () => `${home()}/.herdr/artifacts`;

export const STATUSES = {
  working: { label: "Working", color: "working" },
  ready: { label: "Needs review", color: "done" },
  changes_requested: { label: "Changes requested", color: "blocked" },
  approved: { label: "Approved", color: "idle" },
};
export const FILTERS = [["ready", "Needs review"], ["working", "Working"], ["changes_requested", "Changes requested"], ["approved", "Approved"], ["all", "All"]];

/** An error carrying what the person should read; `missing` when the binary isn't there. */
export class CliError extends Error {
  constructor(message, missing = false) { super(message); this.missing = missing; }
}

// Herdr runs programs with the login shell's PATH. install.sh and `just install` put the binary in ~/.local/bin,
// which many people add only in their interactive shell, so that folder is tried too.
let program = null;
const places = () => [BIN, `${home()}/.local/bin/${BIN}`];

/** The program that last answered, for starting the review server with the same one. */
export const programPath = () => program ?? BIN;
export const forgetProgram = () => { program = null; };

async function started(args) {
  for (const candidate of program ? [program] : places()) {
    let r;
    try { r = await exec(candidate, [args[0], "--json", ...args.slice(1)]); } catch { continue; }
    // A shell answers 127 when it can't find the program.
    if (r.code === 127) continue;
    program = candidate;
    return r;
  }
  program = null;
  throw new CliError(MISSING, true);
}

/** Runs one command with --json and returns its result; throws a CliError with its error text. */
export async function cli(args) {
  const r = await started(args);
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { /* not JSON: reported below */ }
  if (out && !Array.isArray(out) && typeof out.error === "string") throw new CliError(out.error);
  if (r.code !== 0 || out === null) throw new CliError((r.stderr || r.stdout || `${BIN} ${args[0]} failed`).trim());
  return out;
}

// The command lines. The mod's comments and replies are the person's.
export const commands = {
  list: () => ["list"],
  show: (id) => ["show", id],
  // What a person types can start with a hyphen (a list item), so it goes after `--`, where nothing is read as an option.
  comment: (id, body) => ["comment", "--author", "person", "--", id, body],
  reply: (comment, body) => ["reply", "--author", "person", "--", comment, body],
  resolve: (comment) => ["resolve", comment],
  reopen: (comment) => ["reopen", comment],
  send: (comment) => ["send", comment],
  status: (id, status) => {
    if (!STATUSES[status]) throw new CliError(`not a status: ${status}`);
    return ["status", id, status];
  },
};

/**
 * Saves a reply. On a thread already sent to the agent, `send` then types the whole thread into the
 * agent's terminal; its refusal comes back as an error notice, with the reply saved. Throws only
 * when the reply itself fails.
 */
export async function reply(comment, body, sent, call = cli) {
  await call(commands.reply(comment, body));
  if (!sent) return { text: "Reply saved." };
  try { await call(commands.send(comment)); } catch (e) { return { error: true, text: `Reply saved, not sent: ${e.message}` }; }
  return { text: "Reply saved and sent to the agent." };
}

/** The browser review page for one artifact, or several side by side. */
/** Which artifact the person is looking at (null: the library). A slow answer for one they have left is dropped. */
export class Looking {
  constructor() { this.id = null; }
  at(id) { this.id = id ?? null; }
  stillAt(id) { return this.id === (id ?? null); }
}

/** Unsent comment text, kept per artifact, so what was written for one is never saved on another. */
export class Drafts {
  constructor() { this.kept = new Map(); }
  /** Keeps `text` for the artifact being left, and returns what was kept for the one being opened. */
  move(from, to, text) {
    if (from) { if (text.trim()) this.kept.set(from, text); else this.kept.delete(from); }
    return (to && this.kept.get(to)) || "";
  }
  /** Drops the kept text for an artifact once exactly that text has been saved. */
  forget(id, saved) { if (untouched(this.kept.get(id) ?? "", saved)) this.kept.delete(id); }
}

/** True when an editor still holds exactly what was submitted, so clearing it loses nothing. */
export const untouched = (now, submitted) => now.trim() === submitted;

export function reviewUrl(ids) {
  const list = (Array.isArray(ids) ? ids : [ids]).filter(Boolean);
  if (!list.length) throw new CliError("no artifact to review");
  return `${ORIGIN}/review/${list.map(encodeURIComponent).join(",")}`;
}

/** "5m ago" from an ISO time. */
export function ago(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, (now - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** Who published: the agent's name while its terminal runs one, else the address, else a person. */
export function publisherName(address, agents = []) {
  if (!address) return "a person";
  const agent = agents.find((a) => a.address === address);
  if (!agent) return address;
  const name = agent.pane_name || agent.program?.name || agent.app;
  return name ? `${name} (${address})` : address;
}

/** Who wrote a comment or reply. */
export function authorName(author, agents = []) {
  if (!author || author.kind === "person") return "You";
  if (author.kind === "terminal") return publisherName(author.address, agents);
  return "Someone";
}

const quoted = (text, max = 80) => {
  const flat = String(text).replace(/\s+/g, " ").trim();
  return `“${flat.length > max ? `${flat.slice(0, max - 1)}…` : flat}”`;
};

/** Where a comment points, in words. */
export function anchorWords(anchor) {
  if (!anchor) return "On the whole artifact";
  const page = anchor.page ? ` on ${anchor.page}` : "";
  if (anchor.kind === "pin") return anchor.label ? `Pinned on ${anchor.label}${page}` : `Pinned on the page${page}`;
  if (anchor.kind === "text") return `On the text ${quoted(anchor.quote)}${anchor.line ? `, line ${anchor.line}` : ""}`;
  if (anchor.kind === "element") {
    const what = [anchor.label || "an element", anchor.text ? quoted(anchor.text, 60) : null].filter(Boolean).join(" ");
    return `On ${what}${page}`;
  }
  return "On the artifact";
}

/** How many artifacts each filter shows. */
export function counts(list) {
  const out = { all: list.length };
  for (const key of Object.keys(STATUSES)) out[key] = list.filter((a) => a.status === key).length;
  return out;
}

/** `list --json` as library rows, newest change first. */
export function libraryRows(list, filter, agents = [], now = Date.now()) {
  return list
    .filter((a) => filter === "all" || a.status === filter)
    .slice()
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)))
    .map((a) => ({
      id: a.id,
      title: a.title,
      kind: a.kind,
      version: a.version,
      status: a.status,
      statusLabel: STATUSES[a.status]?.label ?? a.status,
      open: a.open_comments ?? 0,
      publisher: publisherName(a.first_publisher, agents),
      changed: ago(a.updated, now),
    }));
}

/** `show --json` as the artifact screen: header, versions newest first, and threads. */
export function artifactView(shown, agents = [], now = Date.now()) {
  const a = shown.artifact, versions = a.versions ?? [];
  const latest = versions[versions.length - 1] ?? null;
  const threads = (shown.comments ?? []).map((c) => ({
    id: c.id,
    anchor: anchorWords(c.anchor),
    author: authorName(c.author, agents),
    body: c.body,
    when: ago(c.at, now),
    version: c.version,
    open: c.open,
    state: c.open ? "Open" : c.resolved_in ? `Resolved in v${c.resolved_in}` : "Resolved",
    sent: Boolean(c.sent_to_agent),
    replies: (c.replies ?? []).map((r) => ({ author: authorName(r.author, agents), body: r.body, when: ago(r.at, now) })),
  }));
  return {
    id: a.id,
    title: a.title,
    kind: a.kind,
    source: a.source,
    status: a.status,
    statusLabel: STATUSES[a.status]?.label ?? a.status,
    publisher: publisherName(a.first_publisher, agents),
    canSend: Boolean(a.first_publisher),
    latest: latest ? { n: latest.n, note: latest.note ?? "", when: ago(latest.at, now) } : null,
    versions: versions.slice().reverse().map((v) => ({ n: v.n, note: v.note ?? "", when: ago(v.at, now), resolves: (v.resolves ?? []).length })),
    threads,
    openCount: threads.filter((t) => t.open).length,
  };
}

/** True when the review server answers. */
export async function serving(get = fetch) {
  try { return (await get(`${ORIGIN}/api/ping`)).status === 200; } catch { return false; }
}

/**
 * Opens the review page for `ids` in the browser, starting the review server first when it isn't
 * answering. `deps` stands in for Herdr's hc, exec and fetch in tests.
 */
export async function openReview(ids, deps) {
  const url = reviewUrl(ids);
  const { hc, run = exec, get = fetch, platform = "macos" } = deps;
  if (!(await serving(get))) {
    const started = await hc(["run", "--bg", "--no-parent", "--name", "artifact-serve", "--", programPath(), "serve"]);
    if (started.code !== 0) throw new CliError((started.stderr || started.stdout || "could not start the review server").trim());
    let up = false;
    for (let i = 0; i < 25 && !up; i++) { await run("sleep", ["0.2"]); up = await serving(get); }
    if (!up) throw new CliError(`The review server did not answer on ${ORIGIN}. Try running: ${BIN} serve`);
  }
  await run(platform === "macos" ? "open" : "xdg-open", [url]);
  return url;
}
