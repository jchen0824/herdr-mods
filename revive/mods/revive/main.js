// Revive: bring back the coding agent a terminal lost, and fork a live one.
//
// The dialog (`mod.open:revive`) lists every session remembered on a terminal:
// the focused one first, with Fork and Resume, then the ones that need you,
// then the rest. The remembering and the automatic resume after a restart are
// done by revive.mjs, from the agents' hooks and the shell's rc file, so they
// work while this dialog, and the app, are closed.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, Input, InputState, TextareaState, Textarea } from "gpui-base";
import { run, theme, focused, home, props, closeOverlay, notify, shared, setShared } from "herdr";
import * as herdr from "herdr";
import { AGENTS, canFork, canRestore, command, shortId, ago, unresumable, needsCommand, cameBack } from "./lib/core.js";
import { updater, VERSION, PROMPT, RELEASES } from "./lib/update.js";
import { engineRunner, nativeSessionNote, openWorktreeFork, recoveryBatch, runRecovery, restoreSnapshot, onWindows as runtimeWindows } from "./lib/runtime.js";

/**
 * Whether `herdr-app check` is loading the dialog: `init()` runs for real
 * there, so it mustn't run the engine or ask GitHub. `checking` came with
 * Herdr 0.1.16; read from the module, not imported by name, so an older
 * Herdr, which has no such export, still loads the mod.
 */
const checking = () => {
  try { return typeof herdr.checking === "function" && herdr.checking() === true; }
  catch { return false; }
};

/**
 * Whether the terminals run on Windows, where herdr-core starts PowerShell: a
 * command shown to copy is written in its syntax there. Read from the module
 * like `checking`, so a Herdr without `window()` still loads the mod.
 */
const onWindows = () => runtimeWindows(herdr);

/**
 * Why a running session can't be forked from here, or null. A fork opens a new
 * terminal with the app's environment and the recorded folder: a session that
 * needs a variable or flag Revive doesn't carry, or whose folder failed the
 * check, would start without it, or elsewhere.
 */
const unforkable = (rec) => (rec?.needs?.length ? `It ran with ${rec.needs.join(", ")}: fork it from its own shell.`
  : rec?.cwdRefused ? "Its folder is missing, not yours, or writable by others." : null);

// svg() paths resolve against the app's folder, like the engine's.
const ICONS = "mods/revive/icons";
const MONO = "JetBrains Mono";
const REFRESH_MS = 4000;
// The dialog grows with its content up to this share of the window; past it, the sessions scroll.
const MAX_SHARE = 0.85;
// Room kept for the header and the footer; a note takes NOTE_H more, the
// new-release strip UPDATE_H, the came-back strip CAME_BACK_H.
const CHROME_H = 150;
const HEADER_H = 80; // Snapshots keep the Revive header above their own panel title.
const NOTE_H = 56;
const UPDATE_H = 150;
const CAME_BACK_H = 80;
// Reboot messages: a change is saved this long after the last keystroke.
const SAVE_MS = 600;
// Send asks for a second click within this long, so a stray one types into no agent.
const CONFIRM_MS = 4000;
// Shared state: the latest came-back resume the person dismissed (lib/core.js cameBack).
const CAME_BACK_SEEN = "revive.cameBack";

/**
 * The tallest the sessions may be, in pixels, so the whole dialog fits the
 * window, or null when the window's size isn't known. A dialog sized by its
 * content can't shrink a part of itself, so the part gets a height of its own.
 */
function listMaxH(extra) {
  let height = null;
  try { height = window.viewport_size()?.height; } catch { /* no window yet */ }
  if (!Number.isFinite(height) || height <= 0) return null;
  // viewport_size is in window px; layout lengths are scaled by the app's zoom.
  let zoom = 1;
  try { zoom = Number(herdr.settings()?.zoom) || 1; } catch { /* older app */ }
  return Math.max(160, Math.floor((height / zoom) * MAX_SHARE) - CHROME_H - extra);
}

/** A folder the way a shell prompt shows it: the home folder as `~`. */
function tilde(path) {
  const h = home();
  if (!path || !h) return path;
  return path === h ? "~" : path.startsWith(h + "/") || path.startsWith(h + "\\") ? "~" + path.slice(h.length) : path;
}

/** A theme color with an alpha (two hex digits), as Herdr's own mods do; any other format is left alone. */
const alpha = (color, aa) => (/^#[0-9a-fA-F]{6}$/.test(color ?? "") ? color + aa : color);

const STATE = {
  running: { word: "Running", color: (t) => t.ansi2 },
  lost: { word: "Lost to a restart", color: (t) => t.ansi3 },
  interrupted: { word: "Interrupted", color: (t) => t.ansi3 },
  failed: { word: "Resume failed", color: (t) => t.ansi1 },
};
const NEEDS_YOU = new Set(["lost", "interrupted", "failed"]);
const GROUPS = {
  recoverable: { name: "Recoverable", color: (t) => t.ansi3, verb: "Resume" },
  failed: { name: "Failed", color: (t) => t.ansi1, verb: "Retry" },
  missing: { name: "Missing", color: (t) => t.muted, verb: "Forget" },
  running: { name: "Running", color: (t) => t.ansi2 },
  saved: { name: "Saved", color: (t) => t.muted },
};
// Claude Code and pi write a session down only once it has a message; until then a resume finds nothing.
const NO_MESSAGE = "This session has no message yet, so there is nothing to fork. Send it one first.";
const NO_MESSAGE_UNRECORDED = "This session has no message yet, so there is nothing to fork or remember. Send it one first.";

const engine = engineRunner(herdr);
const snapshotMessages = {
  "invalid-session": ["Skipped", "Unknown agent or invalid session ID"],
  "unsafe-folder": ["Skipped", "Folder missing, changed, or unsafe"],
  "extra-environment": ["Skipped", "Requires a custom environment or session folder"],
  "unverified-store": ["Skipped", "Revive can't verify this agent's local session store"],
  "missing-session": ["Skipped", "Local session data unavailable"],
  "missing-agent": ["Skipped", "Agent CLI unavailable"],
  "unknown-live": ["Skipped", "Cannot identify another running session of this agent"],
  "extension-disabled": ["Skipped", "The recording extension was disabled"],
  superseded: ["Skipped", "The open request is no longer current"],
  "already-running": ["Running", "Skipped because the session is already running"],
  duplicate: ["Skipped", "Duplicate session in this snapshot"],
  pending: ["Skipped", "An open request is still pending"],
  expired: ["Skipped", "The dialog was delayed. Restore again to retry."],
  "ack-failed": ["Open requested", "Couldn't update the pending request"],
  "release-failed": ["Open skipped or rejected", "Couldn't clear the request"],
  cleared: ["Reservation cleared", "Restore checks running sessions again"],
  "remote-space": ["Skipped", "Switch to a local space to restore"],
  requested: ["Open requested", "Agent startup is unconfirmed"],
  "open-failed": ["Failed", "Herdr rejected the terminal request"],
  "check-failed": ["Failed", "Couldn't verify the snapshot or terminal inventory"],
};
const localSpace = () => {
  const focus = focused();
  if (focus?.terminal?.includes("/") || focus?.space?.includes("/")) return false;
  return !herdr.spaces?.().find((space) => space.active)?.machine;
};

async function snapshotEngine(command, ...args) {
  const r = await engine([command, ...args]);
  if (!r.ok) throw new Error(r.error);
  return r.out.trim() ? JSON.parse(r.out) : null;
}

async function snapshotList() {
  const list = await snapshotEngine("snapshot-list");
  if (!Array.isArray(list)) throw new Error("Invalid snapshot list");
  return list;
}

// ── pieces ──────────────────────────────────────────────────────────────────

const icon = (name, size, color) => svg(`${ICONS}/${name}.svg`).size(size).flex_none().text_color(color);

/** A key, as the dialog shows it on a button or in the footer. */
const kbd = (t, key, onAccent = false) => div().flex_none().px(5).rounded(4).font_family(MONO).text_size(10)
  .when(onAccent, (el) => el.bg(alpha(t.accent_foreground, "24")).text_color(t.accent_foreground))
  .when(!onAccent, (el) => el.bg(t.raised).border_1().border_color(t.border).text_color(t.muted))
  .child(key);

/**
 * A button: `solid` (the one thing to do, in the theme's accent), `outline` or
 * `ghost` (text only). `icon` names a file in icons/, `hint` its key.
 */
function button(t, id, label, onClick, { kind = "outline", icon: name = null, hint = null, disabled = false, small = false } = {}) {
  const solid = kind === "solid";
  const ink = solid ? t.accent_foreground : kind === "ghost" ? t.muted : t.foreground;
  return h_flex().id(id).flex_none().h(small ? 28 : 32).px(small ? 10 : 12).gap(8).items_center().justify_center().rounded(8)
    .text_size(small ? 12 : 12.5).text_color(ink)
    .when(solid, (el) => el.bg(t.accent).font_semibold())
    .when(kind === "outline", (el) => el.bg(t.raised).border_1().border_color(t.border))
    .when(disabled, (el) => el.opacity(0.45))
    .when(!disabled, (el) => el.cursor_pointer().hover((s) => (solid ? s.opacity(0.88) : s.bg(t.hover))))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((e, cx) => { if (!disabled) onClick(e, cx); })
    .when(Boolean(name), (el) => el.child(icon(name, 14, solid ? t.accent_foreground : t.muted)))
    .child(label)
    .when(Boolean(hint), (el) => el.child(kbd(t, hint, solid)));
}

/** A small text link. */
const link = (t, id, label, onClick, color = t.dim) => div().id(id).flex_none().text_size(11.5).text_color(color)
  .cursor_pointer().hover((s) => s.text_color(t.foreground))
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click(onClick).child(label);

/** An on/off switch. */
const toggle = (t, id, on, onClick) => h_flex().id(id).flex_none().w(32).h(18).p(2).rounded(9).items_center()
  .bg(on ? t.accent : alpha(t.foreground, "2e")).when(on, (el) => el.justify_end())
  .cursor_pointer().on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(onClick)
  .child(div().size(14).rounded(7).bg("#ffffff"));

/** A section title, with a count when it has one. */
const section = (t, text, count = null, color = null) => h_flex().gap(8).items_center().mt(18).mb(8)
  .child(div().text_size(11).font_semibold().text_color(t.muted).child(text))
  .when(count !== null, (el) => el.child(div().px(6).rounded(8).text_size(10.5).font_semibold()
    .bg(alpha(color, "24")).text_color(color).child(String(count))));

/** Session state with a colored dot and a text label. */
function status(t, state) {
  const s = STATE[state];
  if (!s) return div();
  const color = s.color(t);
  return h_flex().flex_none().gap(6).items_center().text_size(11.5).font_medium().text_color(color)
    .h(23).px(9).rounded(7).bg(alpha(color, "1b"))
    .child(div().size(6).rounded(3).bg(color))
    .child(s.word);
}

/** Carried flags as chips: each flag with its values. */
function flagChips(t, flags = []) {
  const units = [];
  for (const word of flags.map(String)) {
    if (word.startsWith("-") || !units.length) units.push(word);
    else units[units.length - 1] += ` ${word}`;
  }
  return h_flex().gap(6).flex_wrap().children(units.map((u) => div().px(7).py(3).rounded(6).bg(t.background)
    .border_1().border_color(t.border).font_family(MONO).text_size(10.5).text_color(t.muted).child(u)));
}

/** A line of dim help text in a card. */
const hint = (t, text, color = t.dim) => div().text_size(12).line_height(1.45).text_color(color).child(text);

// Shared layout for the two task dialogs. Only their content scrolls.
const panelTitle = (t, glyph, title, subtitle) => h_flex().flex_none().items_center().gap(12).px(20).py(18)
  .child(div().size(38).flex_none().rounded(11).bg(alpha(t.accent, "20")).flex().items_center().justify_center()
    .child(icon(glyph, 20, t.accent)))
  .child(v_flex().flex_1().min_w(0).gap(3)
    .child(div().truncate().text_size(16).font_semibold().text_color(t.foreground).tooltip(title).child(title))
    .child(div().truncate().text_size(12).text_color(t.muted).child(subtitle)));

const panelBody = (id, extra = 0) => v_flex().id(id).px(20).py(16).gap(12)
  .max_h(listMaxH(8 + extra) ?? 440 - extra).overflow_y_scroll();
const panelFooter = t => h_flex().flex_none().items_center().gap(10).px(20).py(14).bg(t.popover);
const panelCard = t => v_flex().flex_none().min_w(0).gap(10).p(14).rounded(11).bg(t.raised)
  .border_1().border_color(t.border);
const caption = (t, text) => div().text_size(11).font_medium().text_color(t.muted).child(text);
const badge = (color, text) => div().flex_none().px(8).py(3).rounded(6).text_size(11).font_medium()
  .text_color(color).bg(alpha(color, "18")).child(text);
const divider = t => div().h(1).flex_none().bg(t.border);
const panelLayout = (t, title, body, footer) => v_flex().text_color(t.foreground)
  .child(title).child(divider(t)).child(body).child(divider(t)).child(footer);
const sessionCount = n => `${n} session${n === 1 ? "" : "s"}`;
// Herdr's JS runtime can ignore options passed to toLocaleString.
function snapshotDate(created) {
  const d = new Date(created);
  const month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getMonth()];
  const time = [d.getHours(), d.getMinutes()].map(n => String(n).padStart(2, "0")).join(":");
  return `${d.getDate()} ${month} ${d.getFullYear()}  ·  ${time}`;
}

const nameField = (t, state) => div().px(12).py(8).rounded(8).bg(t.background)
  .border_1().border_color(alpha(t.accent, "99")).text_size(13).child(Input.new(state));
const snapshotCandidate = e => e.rec && (!e.unrecorded || e.native) && !e.address.includes("/");
const hasChangeCounts = preview => ["staged", "unstaged", "untracked"]
  .every(key => Number.isInteger(preview?.changes?.[key]));
const pathLine = (t, path) => h_flex().min_w(0).items_center().gap(7)
  .child(icon("folder", 14, t.muted))
  .child(div().flex_1().min_w(0).truncate().text_ellipsis_middle().font_family(MONO).text_size(11.5)
    .text_color(t.muted).tooltip(path).child(tilde(path)));

// ── the dialog ──────────────────────────────────────────────────────────────

export default class Revive extends View {
  init(_props, cx) {
    this.entries = [];
    this.setup = null;
    this.loading = true;
    this.note = null;
    this.action = null;
    this.checking = null;
    this.programs = {};
    this.dashboard = null;
    this.snapshotView = null;
    this.deleteId = null;
    this.snapshotBusy = false;
    this.snapshotNote = null;
    this.snapshotResults = [];
    this.focus = focused()?.terminal ?? null;
    // The reboot messages page (`M`): what the engine keeps, its text areas, edits not yet saved.
    this.page = "sessions";
    this.msgs = null;
    this.loadingMessages = false;
    this.areas = {};
    this.pending = {};
    this.saveChain = Promise.resolve();
    this.revs = {};
    this.confirmGen = 0;
    this.saveGen = 0;
    this.typing = null;
    this.confirmSend = false;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.update = updater({ shared, setShared, fetch, wait: (ms) => new Promise((done) => cx.timer.after(ms, () => done())) });
    // Under `herdr-app check`: draw, but run nothing (no engine, no refresh, no GitHub).
    if (checking()) {
      this.loading = false;
      this.checkName = InputState.new({ placeholder: "Snapshot name" });
      this.checkBranch = InputState.new({ placeholder: "New branch name" });
      return;
    }
    // An overlay may not take focus while it is still opening; ask again once it is up.
    cx.timer.after(120, () => this.handle.focus());
    this.load(cx, { setup: true });
    // For the footer's dot: whether the post-reboot message is on.
    this.loadMessages(cx);
    cx.timer.every(REFRESH_MS, (cx) => this.load(cx));
    cx.spawn(async (cx) => { await this.update.check(); cx.notify(); });
    cx.spawn(async (cx) => { await this.loadPrograms(); cx.notify(); });
  }

  /**
   * Herdr's own icon and tile for each agent (`knownAgents`, keyed by the
   * program table's key). A Herdr without it, or an agent it doesn't list,
   * gets a lettered tile.
   */
  async loadPrograms() {
    try {
      if (typeof herdr.knownAgents !== "function") return;
      const list = await herdr.knownAgents();
      for (const p of list ?? []) if (p?.key) this.programs[p.key] = p;
    } catch { /* lettered tiles */ }
  }

  program(key) {
    const agent = AGENTS[key];
    for (const name of [key, agent?.bin, ...(agent?.apps ?? [])]) if (name && this.programs[name]?.icon) return this.programs[name];
    return null;
  }

  /** The agent's icon on a tile of its color. */
  agentTile(t, key, size) {
    const p = this.program(key);
    const glyph = Math.round(size * 0.55);
    return div().size(size).flex_none().rounded(Math.round(size * 0.27)).flex().items_center().justify_center()
      .bg(p?.tile ? alpha(p.tile, "2e") : alpha(t.foreground, "1f"))
      .child(p ? (p.tint ? svg(p.icon).size(glyph).text_color(p.color ?? t.foreground) : image(p.icon).w(glyph).h(glyph))
        : div().text_size(Math.round(size * 0.42)).font_semibold().text_color(t.muted)
          .child((AGENTS[key]?.name ?? key ?? "?").slice(0, 1).toUpperCase()));
  }

  /**
   * Asks the engine for the list. A request made while one is running (after
   * a click) runs again when that one returns, so its answer isn't stale.
   * Errors from the list itself go away once it works again; an action's stay
   * until the next action.
   */
  load(cx, { setup = false } = {}) {
    if (this.dashboard) { this.loadRecovery(cx); return; }
    if (setup) this.wantSetup = true;
    if (this.fetching) { this.again = true; return; }
    this.fetching = true;
    this.again = false;
    cx.spawn(async (cx) => {
      const args = ["list"];
      if (this.focus && !this.focus.includes("/")) args.push("--focus", this.focus, "--worktree");
      if (this.wantSetup || !this.setup) { args.push("--setup"); this.wantSetup = false; }
      const r = await engine(args);
      this.fetching = false;
      this.loading = false;
      let failure = r.ok ? null : r.error;
      if (r.ok) {
        try {
          const data = JSON.parse(r.out);
          this.entries = data.entries ?? [];
          if (data.setup) this.setup = data.setup;
        } catch { failure = "revive.mjs answered something that isn't JSON."; }
      }
      if (failure) this.note = { level: "error", text: failure, from: "list" };
      else if (this.note?.from === "list") this.note = null;
      cx.notify();
      if (this.again) this.load(cx);
    });
  }

  close() { closeOverlay(props().overlay); }

  current() { return this.entries.find((e) => e.address === this.focus) ?? null; }

  get busy() { return Boolean(this.action || this.checking); }

  fork(entry, place, cx) {
    if (this.busy || entry?.forkable === false || unforkable(entry?.rec)) return;
    const argv = command(entry?.rec, "fork");
    if (!argv) return;
    const open = () => {
      this.close();
      run("terminal.open", { argv, folder: entry.rec.cwd ?? undefined, place });
    };
    if (!entry.native) return open();
    // The daemon can switch conversations while the dialog is open.
    this.checking = place;
    this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const { entries } = await snapshotEngine("list", "--focus", entry.address);
        const fresh = entries.find(e => e.address === entry.address);
        if (!fresh?.native || !fresh.forkable || fresh.pid !== entry.pid || fresh.rec.session !== entry.rec.session ||
            fresh.rec.cwd !== entry.rec.cwd || unforkable(fresh.rec)) throw new Error("Session changed. Refresh and try again.");
        open();
      } catch (error) {
        this.note = { level: "error", text: error.message };
      } finally {
        this.checking = null;
        cx.notify();
      }
    });
  }

  previewWorktree(entry, cx, review = !entry?.worktree?.id) {
    if (this.busy || this.worktreeView || !localSpace()) return;
    if (!entry?.worktree) return;
    const { review: saved, ...preview } = entry.worktree;
    if (review && saved) {
      this.worktreeView = { preview: saved.preview, done: true, note: saved.text };
      cx.notify();
      return;
    }
    if (!preview.id || entry.state !== "running") return;
    const branch = InputState.new({ placeholder: "New branch name" });
    branch.set_value(preview.suggestedBranch);
    branch.on("submit", (_e, cx) => this.confirmWorktree(cx));
    this.worktreeView = { address: entry.address, preview, branch };
    cx.notify();
    cx.timer.after(0, () => this.worktreeView?.branch?.focus());
  }

  backFromWorktree(cx) {
    if (this.worktreeView.busy) return;
    this.worktreeView = null;
    this.handle.focus();
    this.load(cx);
    cx.notify();
  }

  confirmWorktree(cx) {
    const view = this.worktreeView;
    if (!view || view.busy || view.done || !hasChangeCounts(view.preview) || !localSpace()) return;
    const branch = view.branch.value();
    view.busy = true;
    view.note = "Creating Git branch and worktree…";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const request = await snapshotEngine("worktree-create", view.address, JSON.stringify(view.preview), branch);
        if (request.error) {
          view.note = `${request.error} · ${branch} · ${view.preview.target}`;
        } else if (request.changed) {
          view.preview = request.changed;
          view.note = "The source changed. Review the updated details before confirming.";
        } else if (request.pending) {
          view.preview = request.pending.preview;
          view.done = true;
          view.note = request.pending.text;
        } else {
          view.done = true;
          const result = await openWorktreeFork(request, {
            local: localSpace,
            open: async (options) => {
              notify({ title: "Revive worktree created", body: `${request.branch} · ${request.target}` });
              await run("terminal.open", options);
            },
            status: () => snapshotEngine("worktree-status", view.address, view.preview.id),
            wait: (ms) => new Promise(resolve => cx.timer.after(ms, resolve)),
            report: (note) => { view.note = note; cx.notify(); },
          });
          view.note = result.text;
          notify({ title: "Revive worktree fork", body: result.text, level: result.ok ? "success" : "error" });
        }
      } catch (err) {
        view.note = `${err.message} · ${branch} · ${view.preview.target}`;
      } finally {
        view.busy = false;
        cx.notify();
        if (!view.done) cx.timer.after(0, () => this.worktreeView === view && view.branch.focus());
      }
    });
  }

  worktreePanel(t) {
    const { preview, busy, done, note, branch } = this.worktreeView;
    const { staged, unstaged, untracked } = preview?.changes ?? {};
    const dirty = staged || unstaged || untracked;
    const count = (n, label, color) => h_flex().items_center().gap(6)
      .child(div().size(6).rounded(3).bg(n ? color : t.dim))
      .child(div().text_size(12).font_semibold().child(String(n)))
      .child(div().text_size(12).text_color(t.muted).child(label));
    const title = panelTitle(t, "branch", "Fork into Worktree",
      done ? "Review the checkout and the forked session." : "Continue this conversation in a separate Git checkout.");
    const body = panelBody(`revive-worktree-${done ? "review" : "new"}`);
    const footer = panelFooter(t)
      .child(button(t, "worktree-back", done ? "Back" : "Cancel", (_e, cx) => this.backFromWorktree(cx),
        { kind: "ghost", disabled: busy }));
    if (!preview) {
      body.child(hint(t, note || "Worktree preview unavailable.", t.ansi3));
      return panelLayout(t, title, body, footer);
    }
    const known = hasChangeCounts(preview);
    body.child(panelCard(t)
      .child(h_flex().items_center().gap(9)
        .child(icon("branch", 16, t.accent))
        .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(13).font_semibold()
          .tooltip(preview.branch).child(preview.branch === "HEAD" ? "Detached HEAD" : preview.branch))
        .child(caption(t, "HEAD"))
        .child(div().font_family(MONO).text_size(12).text_color(t.accent).child(shortId(preview.commit))))
      .child(pathLine(t, preview.root))
      .child(divider(t))
      .child(!known ? hint(t, "Local change counts unavailable. Go back and refresh.", t.ansi3)
        : h_flex().items_center().gap(18).flex_wrap()
        .child(count(staged, "staged", t.ansi2))
        .child(count(unstaged, "unstaged", t.ansi3))
        .child(count(untracked, "untracked", t.ansi4))
        .child(div().flex_1())
        .child(badge(dirty ? t.ansi3 : t.ansi2, dirty ? "Local changes" : "Clean"))));
    if (dirty) body.child(hint(t, "The fork starts from HEAD. Local changes stay in the source folder.", t.muted));
    if (!done) body.child(v_flex().flex_none().gap(7)
      .child(caption(t, "NEW BRANCH"))
      .child(busy ? hint(t, branch.value(), t.foreground) : nameField(t, branch)));
    body.child(v_flex().flex_none().gap(7)
      .child(caption(t, "DESTINATION"))
      .child(pathLine(t, preview.target))
      .when(!!preview.folder && !!preview.target && preview.folder !== preview.target, el => el.child(hint(t,
        `Opens in ${preview.folder.slice(preview.target.length + 1)}`, t.muted)))
      .when(preview.rootFallback, el => el.child(hint(t,
        "The source subfolder is absent from HEAD. Codex will open at the worktree root.", t.ansi3))));
    if (note) body.child(hint(t, note, busy || done ? t.foreground : t.ansi3));
    footer.child(div().flex_1())
      .when(!done, el => el.child(button(t, "worktree-confirm", busy ? "Creating…" : "Create and fork",
        (_e, cx) => this.confirmWorktree(cx), { kind: "solid", icon: "fork-tab", disabled: busy || !known || !localSpace() })));
    return panelLayout(t, title, body, footer);
  }

  resume(entry, cx) {
    if (this.busy || unresumable(entry?.rec)) return;
    this.action = "resume";
    this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await engine(["resume", entry.address]);
      this.action = null;
      if (!r.ok) { this.note = { level: "error", text: r.error }; cx.notify(); return; }
      this.close();
      run("pane.focus", { terminal: entry.address });
    });
  }

  /**
   * Writes the record a Claude Code session started before Revive was
   * installed never got, as its SessionStart would have (`revive.mjs adopt T`).
   * The engine says why when it won't; the list then shows it as remembered.
   */
  remember(entry, cx) {
    if (this.busy || !entry?.unrecorded || !entry.rememberable) return;
    this.action = "remember";
    this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await engine(["adopt", entry.address]);
      this.action = null;
      if (!r.ok) this.note = { level: "error", text: r.error };
      this.load(cx);
    });
  }

  setAuto(entry, on, cx) {
    this.note = null;
    cx.spawn(async (cx) => {
      const r = await engine(["auto", entry.address, on ? "on" : "off"]);
      if (!r.ok) this.note = { level: "error", text: r.error };
      this.load(cx);
    });
  }

  /** omp only: resume with --restore, which goes on with the unfinished turn. */
  setRestore(entry, on, cx) {
    this.note = null;
    cx.spawn(async (cx) => {
      const r = await engine(["restore", entry.address, on ? "on" : "off"]);
      if (!r.ok) this.note = { level: "error", text: r.error };
      else if (on) this.note = { level: "info", text: "omp will go on with its unfinished turn when this session comes back, and may run its tools again." };
      this.load(cx);
    });
  }

  install(cx) {
    if (this.busy) return;
    this.action = "install";
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await engine(["install"]);
      this.action = null;
      this.note = r.ok ? { level: "info", text: r.out.trim() } : { level: "error", text: r.error };
      if (r.ok) notify({ title: "Revive", body: "Installed. New agent sessions are remembered from now on.", level: "success" });
      this.load(cx, { setup: true });
    });
  }

  snapshotAction(cx, fallback, action) {
    if (this.snapshotBusy) return;
    this.snapshotBusy = true;
    this.snapshotNote = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await action(cx); }
      catch { this.snapshotNote = fallback; }
      finally { this.snapshotBusy = false; cx.notify(); }
    });
  }

  showSnapshots(cx) {
    if (this.snapshotBusy) return;
    if (this.snapshotView) this.handle.focus();
    this.deleteId = null;
    this.snapshotView = "list";
    this.snapshots = [];
    this.snapshotAction(cx, "Couldn't read local snapshots.", async () => {
      this.snapshots = await snapshotList();
    });
  }

  refreshSnapshots(cx) {
    if (this.snapshotBusy || this.deleteId) return;
    if (this.snapshotView === "list") this.showSnapshots(cx);
    else if (this.snapshotView === "detail") this.showSnapshot(this.snapshot.id, cx);
  }

  nameSnapshot(cx) {
    if (this.snapshotBusy) return;
    this.deleteId = null;
    this.snapshotView = "name";
    this.snapshotNote = null;
    if (!this.snapshotName) {
      this.snapshotName = InputState.new({ placeholder: "Snapshot name" });
      this.snapshotName.on("submit", (_e, cx) => { if (this.snapshotView === "name" && this.entries.some(snapshotCandidate)) this.saveSnapshot(cx); });
    }
    this.snapshotName.set_value("");
    cx.notify();
    cx.timer.after(0, () => {
      if (this.snapshotView === "name") this.snapshotName.focus();
    });
  }

  saveSnapshot(cx) {
    const name = this.snapshotName.value().trim();
    if (!name || name.length > 80 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name)) {
      this.snapshotNote = "Enter a snapshot name of 1–80 characters.";
      cx.notify();
      return;
    }
    this.snapshotAction(cx, "Couldn't save a snapshot. Check that eligible sessions and local state are available.", async () => {
      this.openSnapshot(await snapshotEngine("snapshot-save", name));
    });
  }

  showSnapshot(id, cx) {
    if (this.snapshotBusy) return;
    this.deleteId = null;
    this.snapshotAction(cx, "This snapshot is missing, damaged, or has been edited.", async () => {
      try {
        this.openSnapshot(await snapshotEngine("snapshot-show", id));
      } catch (error) {
        if (this.snapshotView === "detail") {
          this.snapshotView = "list";
          this.snapshots = [];
          this.snapshots = await snapshotList();
        }
        throw error;
      }
    });
  }

  openSnapshot(snapshot) {
    if (!snapshot?.id || !Array.isArray(snapshot.entries)) throw new Error("Invalid snapshot");
    this.snapshot = snapshot;
    this.snapshotResults = [];
    this.snapshotTokens = [];
    this.snapshotView = "detail";
    this.handle.focus();
  }

  deleteSnapshot(id, cx) {
    this.snapshotAction(cx, "Couldn't delete the snapshot.", async () => {
      await snapshotEngine("snapshot-delete", id);
      this.deleteId = null;
      this.snapshotView = "list";
      this.snapshots = [];
      try { this.snapshots = await snapshotList(); }
      catch { this.snapshotNote = "Snapshot deleted. Couldn't refresh the list."; }
    });
  }

  clearPending(index, cx) {
    const { agent, session } = this.snapshot.entries[index];
    const token = this.snapshotTokens[index];
    this.snapshotAction(cx, "Couldn't clear the pending request. Try again.", async () => {
      const result = await snapshotEngine("snapshot-release", agent, session, token);
      this.snapshotTokens[index] = null;
      if (result.status === "replaced") {
        this.snapshotNote = "A newer request is pending. Restore again to check its status.";
      } else this.snapshotResults[index] = "cleared";
    });
  }

  restoreSelectedSnapshot(cx) {
    if (this.snapshotBusy) return;
    this.snapshotResults = [];
    this.snapshotTokens = [];
    this.snapshotAction(cx, "Couldn't restore the snapshot.", async (cx) => {
      await restoreSnapshot(this.snapshot, {
        prepare: (id, index) => snapshotEngine("snapshot-prepare", id, String(index), "--reserve"),
        canSubmit: (id, index, token) => snapshotEngine("snapshot-can-submit", id, String(index), token),
        acknowledge: (agent, session, token) => snapshotEngine("snapshot-ack", agent, session, token),
        release: (agent, session, token) => snapshotEngine("snapshot-release", agent, session, token),
        open: (request) => run("terminal.open", request),
        local: localSpace,
        onResult: (index, result, token) => {
          this.snapshotResults[index] = result;
          this.snapshotTokens[index] = token;
          cx.notify();
        },
      });
    });
  }

  backFromSnapshot(cx) {
    if (this.snapshotBusy) return;
    if (this.snapshotView !== "list") {
      this.showSnapshots(cx);
      return;
    }
    this.snapshotView = null;
    this.deleteId = null;
    this.snapshotNote = null;
    this.handle.focus();
    cx.notify();
  }

  // ── reboot messages ──

  /** The reboot messages page. Its text areas are made once the engine has said what is saved. */
  openMessages(cx) {
    this.page = "messages";
    this.note = null;
    if (!checking()) this.loadMessages(cx);
    cx.notify();
  }

  // Share the footer's in-flight request with the page, even across a close and reopen.
  loadMessages(cx) {
    if (this.msgs) { this.makeAreas(); return; }
    if (this.loadingMessages) return;
    this.loadingMessages = true;
    cx.spawn(async (cx) => {
      const r = await engine(["messages"]);
      this.loadingMessages = false;
      if (r.ok) {
        try { this.msgs = JSON.parse(r.out); }
        catch { /* A failed footer load can be retried when the page opens. */ }
      }
      if (this.page === "messages") {
        if (this.msgs) this.makeAreas();
        else this.note = { level: "error", text: r.error || "revive.mjs answered something that isn't JSON." };
      }
      cx.notify();
    });
  }

  makeAreas() {
    for (const k of ["pre", "post"]) {
      if (this.areas[k]) continue;
      const area = TextareaState.new({ value: this.msgs[k] });
      area.set_auto_grow(3, 7);
      area.on("change", (_e, cx) => {
        if (area.value() === this.msgs[k]) return;
        this.msgs[k] = area.value();
        this.pending[k] = true;
        this.revs[k] = (this.revs[k] ?? 0) + 1;
        // Armed for the text it had: a changed message needs confirming again.
        if (k === "pre") this.confirmSend = false;
        const gen = ++this.saveGen;
        cx.notify();
        cx.timer.after(SAVE_MS, (cx2) => { if (gen === this.saveGen) this.saveMessages(cx2 ?? cx); });
      });
      area.on("focus", (_e, cx) => { this.typing = k; cx.notify(); });
      area.on("blur", (_e, cx) => { if (this.typing === k) this.typing = null; cx.notify(); });
      this.areas[k] = area;
    }
  }

  /**
   * Runs FN after every earlier save, toggle, reset and send has finished.
   * Each reads the settings file and writes it back: two at once could undo
   * each other, and a send must go out with the text last typed.
   */
  queue(fn) {
    const run = this.saveChain.then(fn, fn);
    this.saveChain = run.catch(() => {});
    return run;
  }

  /**
   * Writes the edits not saved yet; resolves to the engine's answer. An edit
   * stays pending until the engine has it, so a failed save is tried again
   * with the latest text, and one typed meanwhile is saved next.
   */
  async writePending() {
    const keys = ["pre", "post"].filter((k) => this.pending[k]);
    if (!keys.length) return { ok: true };
    for (const k of keys) this.pending[k] = false;
    const r = await engine(["messages", "set", ...keys.flatMap((k) => [`--${k}`, this.msgs[k]])]);
    if (!r.ok) {
      for (const k of keys) this.pending[k] = true;
      return { ...r, saveError: true };
    }
    if (this.note?.source === "save") this.note = null;
    return r;
  }

  flush() { return this.queue(() => this.writePending()); }

  saveMessages(cx) {
    cx.spawn(async (cx) => {
      const r = await this.flush();
      if (!r.ok) this.note = { level: "error", source: "save", text: `Not saved: ${r.error}` };
      cx.notify();
    });
  }

  /**
   * A change the engine answers with the messages as they now apply: the
   * toggle, a reset. Not if the edits before it couldn't be saved: the
   * person would see text the file doesn't hold.
   */
  changeMessages(args, cx, stale = () => false) {
    this.note = null;
    cx.spawn(async (cx) => {
      const r = await this.queue(async () => {
        const saved = await this.writePending();
        if (!saved.ok) return { ...saved, error: `Not saved: ${saved.error}` };
        // Overtaken by the person while it waited its turn: do nothing.
        if (stale()) return { ok: true, skipped: true };
        return engine(["messages", "set", ...args]);
      });
      if (r.skipped) { cx.notify(); return; }
      if (!r.ok) this.note = { level: "error", source: r.saveError ? "save" : "settings", text: r.error };
      else {
        try {
          const next = JSON.parse(r.out);
          // Typed while this ran: the text area has it, the next save writes it.
          for (const k of ["pre", "post"]) if (this.pending[k]) next[k] = this.msgs[k];
          if (next.pre !== this.msgs.pre) this.confirmSend = false;
          this.msgs = next;
          // A CLI edit can change either field between the load and a toggle or reset.
          for (const k of ["pre", "post"]) {
            if (this.areas[k].value() !== next[k]) this.areas[k].set_value(next[k]);
          }
        } catch { this.note = { level: "error", text: "revive.mjs answered something that isn't JSON." }; }
      }
      cx.notify();
    });
  }

  /** A reset that waited behind other work is dropped if the person typed in that message since. */
  resetMessage(k, cx) {
    if (k === "pre") this.confirmSend = false;
    const rev = this.revs[k] ?? 0;
    this.changeMessages(["--reset", k], cx, () => (this.revs[k] ?? 0) !== rev);
  }

  /** The first click (or S) arms Send; the second, within CONFIRM_MS, types the message into every running agent. */
  sendPre(cx) {
    const text = this.areas.pre?.value();
    if (this.busy || !text?.trim() || text !== this.msgs?.pre) return;
    if (!this.confirmSend) {
      this.confirmSend = true;
      const gen = ++this.confirmGen;
      cx.notify();
      cx.timer.after(CONFIRM_MS, (cx2) => { if (gen === this.confirmGen) { this.confirmSend = false; (cx2 ?? cx).notify(); } });
      return;
    }
    this.confirmSend = false;
    // The message as it reads now, when the person confirms: what goes out, whatever is typed after.
    this.action = "broadcast";
    this.note = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try {
        // After the saves before it, with the text as last typed.
        r = await this.queue(async () => {
          const saved = await this.writePending();
          return saved.ok ? engine(["broadcast", "--text", text]) : { ...saved, error: `Not sent: the message couldn't be saved. ${saved.error}` };
        });
      } finally { this.action = null; }
      if (!r.ok) { this.note = { level: "error", text: r.error }; cx.notify(); return; }
      let out;
      try { out = JSON.parse(r.out); } catch { this.note = { level: "error", text: "revive.mjs answered something that isn't JSON." }; cx.notify(); return; }
      const where = (x) => this.entries.find((e) => e.address === x.terminal)?.where ?? x.terminal;
      const sent = out.sent ?? [], failed = out.failed ?? [];
      const parts = [sent.length === 0 ? "No running agent got it." : `Sent to ${sent.length === 1 ? "1 agent" : `${sent.length} agents`}: ${sent.map(where).join(", ")}.`];
      if (failed.length) parts.push(`Not sent to ${failed.map((x) => `${where(x)} (${AGENTS[x.agent]?.name ?? x.agent}: ${x.error})`).join(", ")}.`);
      this.note = { level: failed.length || !sent.length ? "error" : "info", text: parts.join(" ") };
      if (sent.length && !failed.length) notify({ title: "Revive", body: parts[0], level: "success", timeout: 3000 });
      cx.notify();
    });
  }

  back(cx) {
    this.saveMessages(cx);
    this.page = "sessions";
    this.confirmSend = false;
    this.note = null;
    this.typing = null;
    this.handle.focus();
    cx.notify();
  }

  snapshotPanel(t) {
    const busy = this.snapshotBusy;
    const list = this.snapshotView === "list";
    const naming = this.snapshotView === "name";
    const confirming = this.snapshotView === "detail" && this.deleteId === this.snapshot.id;
    const body = panelBody("revive-snapshots-" + this.snapshotView, HEADER_H + (confirming ? NOTE_H : 0));
    const footer = panelFooter(t)
      .child(button(t, "snapshot-back", list ? "Back" : "Snapshots", (_e, cx) => this.backFromSnapshot(cx),
        { kind: "ghost", icon: "back", disabled: busy }))
      .when(!naming, el => el.child(button(t, "snapshot-refresh", "Refresh", (_e, cx) => this.refreshSnapshots(cx),
        { kind: "ghost", small: true, icon: "refresh", hint: "R", disabled: busy || !!this.deleteId })))
      .child(div().flex_1());
    if (this.snapshotNote) body.child(hint(t, this.snapshotNote, t.ansi3));
    if (list) {
      const available = this.entries.some(snapshotCandidate);
      const title = panelTitle(t, "layers", "Session snapshots", "Save a group of sessions and reopen them later.")
        .child(button(t, "snapshot-new", "New snapshot", (_e, cx) => this.nameSnapshot(cx),
          { kind: "solid", icon: "plus", disabled: busy || !available }));
      if (!this.snapshots.length) {
        body.child(this.emptyCard(t, busy ? "Loading snapshots…" : "No snapshots yet",
          busy ? null : "Save a snapshot before switching tasks to keep your place."));
      }
      for (const item of this.snapshots) {
        const { id, name, invalid, count, created } = item;
        body.child(panelCard(t)
          .child(h_flex().items_center().gap(12)
            .child(icon(invalid ? "alert" : "layers", 17, invalid ? t.ansi3 : t.muted))
            .child(v_flex().flex_1().min_w(0).gap(4)
              .child(div().truncate().text_size(13.5).font_semibold().tooltip(name ?? id).child(invalid ? "Damaged snapshot" : name))
              .child(div().truncate().text_size(11.5).text_color(t.muted).child(invalid ? id : snapshotDate(created))))
            .when(!invalid, row => row
              .child(badge(t.accent, sessionCount(count)))
              .child(button(t, "snapshot-" + id, "View", (_e, cx) => this.showSnapshot(id, cx), { small: true, disabled: busy })))
            .child(this.snapshotTrash(t, id, name)))
          .when(this.deleteId === id, el => el.child(this.confirmDelete(t, id))));
      }
      if (!available && !busy) body.child(hint(t, "Start or remember a local session to save a snapshot.", t.muted));
      footer.child(hint(t, "Saved on this computer", t.muted));
      return panelLayout(t, title, body, footer);
    }
    if (naming) {
      const candidates = this.entries.filter(snapshotCandidate);
      const title = panelTitle(t, "layers", "New snapshot", "Keep these sessions together so you can reopen them later.");
      body.child(v_flex().flex_none().gap(7).child(caption(t, "SNAPSHOT NAME")).child(nameField(t, this.snapshotName)))
        .child(caption(t, "CURRENT SESSIONS"));
      for (const { rec } of candidates) {
        body.child(h_flex().flex_none().items_center().gap(10)
          .child(this.agentTile(t, rec.agent, 26))
          .child(div().font_medium().text_size(12.5).child(AGENTS[rec.agent]?.name ?? "Unknown agent"))
          .child(div().font_family(MONO).text_size(11).text_color(t.muted).child(shortId(rec.session)))
          .child(div().flex_1().min_w(0).truncate().text_ellipsis_start().text_right().text_size(12).text_color(t.muted)
            .child(tilde(rec.cwd) ?? "")));
      }
      body.child(hint(t, "Revive checks sessions again when you save. Conversation text stays with each agent.", t.muted));
      footer.child(button(t, "snapshot-save", busy ? "Saving…" : "Save snapshot", (_e, cx) => this.saveSnapshot(cx),
        { kind: "solid", icon: "layers", disabled: busy || !candidates.length }));
      return panelLayout(t, title, body, footer);
    }
    const { id, name, created, entries } = this.snapshot;
    const title = v_flex().flex_none()
      .child(panelTitle(t, "layers", name, `${snapshotDate(created)}  ·  ${sessionCount(entries.length)}`)
        .child(this.snapshotTrash(t, id, name)))
      .when(confirming, el => el.child(this.confirmDelete(t, id).px(20).pb(14)));
    if (!localSpace()) body.child(hint(t, "Switch to a local space to restore.", t.ansi3));
    for (const [i, entry] of entries.entries()) body.child(this.snapshotSession(t, entry, i));
    footer.child(button(t, "snapshot-restore", busy ? "Working…" : "Restore snapshot", (_e, cx) => this.restoreSelectedSnapshot(cx),
      { kind: "solid", icon: "logo", disabled: busy || !!this.deleteId || !localSpace() }));
    return panelLayout(t, title, body, footer);
  }

  snapshotTrash(t, id, name) {
    return h_flex().id("snapshot-delete-" + id).size(28).rounded(7).items_center().justify_center()
      .tooltip("Delete snapshot").accessibility_label("Delete " + (name ?? id))
      .when(!this.snapshotBusy, el => el.cursor_pointer().hover(s => s.bg(alpha(t.ansi1, "20"))))
      .on_click((_e, cx) => {
        if (this.snapshotBusy) return;
        this.deleteId = this.deleteId === id ? null : id;
        cx.notify();
      })
      .child(icon("trash", 15, this.deleteId === id ? t.ansi1 : t.muted));
  }

  confirmDelete(t, id) {
    return h_flex().flex_none().items_center().gap(8).flex_wrap()
      .child(div().flex_1().child(hint(t, "Delete this snapshot? Your sessions will stay intact.", t.foreground)))
      .child(button(t, "keep-" + id, "Cancel", (_e, cx) => { this.deleteId = null; cx.notify(); },
        { small: true, disabled: this.snapshotBusy }))
      .child(button({ ...t, accent: t.ansi1, accent_foreground: t.background }, "confirm-" + id, "Delete",
        (_e, cx) => this.deleteSnapshot(id, cx), { kind: "solid", small: true, disabled: this.snapshotBusy }));
  }

  snapshotSession(t, entry, index) {
    const { agent, session, cwd, terminal, workspace, git, flags, reason } = entry;
    const modelAt = flags.indexOf("--model");
    const context = [workspace, terminal, git?.ref, modelAt >= 0 && flags[modelAt + 1]].filter(Boolean).join("  ·  ");
    const result = this.snapshotResults[index];
    const [label, message] = snapshotMessages[result ?? reason] ?? ["Ready to check"];
    const pending = result && this.snapshotTokens?.[index];
    const color = !message ? t.muted : result === "requested" ? t.accent : result === "already-running" ? t.ansi2
      : result === "open-failed" || result === "check-failed" ? t.ansi1 : t.ansi3;
    return panelCard(t)
      .child(h_flex().items_center().gap(10)
        .child(this.agentTile(t, agent, 32))
        .child(v_flex().flex_1().min_w(0).gap(3)
          .child(h_flex().items_center().gap(8)
            .child(div().text_size(13).font_semibold().child(AGENTS[agent]?.name ?? "Unknown agent"))
            .child(div().font_family(MONO).text_size(11).text_color(t.muted).child(shortId(session))))
          .when(!!context, col => col.child(div().truncate().text_size(11.5).text_color(t.muted).tooltip(context).child(context))))
        .child(badge(color, label)))
      .when(!!cwd, el => el.child(pathLine(t, cwd)))
      .when(!!git?.worktree && git.worktree !== cwd, el => el.child(hint(t, "Worktree " + tilde(git.worktree), t.muted)))
      .when(!!message, el => el.child(hint(t, message, color)))
      .when(!!pending, el => el.child(hint(t, "Clear only if startup failed. This won't stop a starting agent.", t.muted))
        .child(button(t, "snapshot-clear-" + index, "Clear pending request", (_e, cx) => this.clearPending(index, cx),
          { small: true, disabled: this.snapshotBusy })));
  }

  showRecovery(cx) {
    if (this.snapshotBusy) return;
    if (this.snapshotView) {
      this.snapshotView = null;
      this.deleteId = null;
      this.handle.focus();
    }
    this.dashboard = { rows: [], filter: null, results: [], pending: null, busy: false };
    this.loadRecovery(cx);
    cx.notify();
  }

  backFromRecovery(cx) {
    if (this.dashboard.busy) return;
    if (this.dashboard.pending) this.dashboard.pending = null;
    else this.dashboard = null;
    this.load(cx);
    cx.notify();
  }

  loadRecovery(cx) {
    const view = this.dashboard;
    if (view.fetching || view.pending || view.busy) return;
    const request = {};
    view.fetching = request;
    cx.spawn(async (cx) => {
      const result = await engine(["recovery"]);
      if (this.dashboard !== view || view.fetching !== request) return;
      view.fetching = null;
      if (view.pending || view.busy) return;
      try {
        if (!result.ok) throw new Error(result.error);
        const { entries } = JSON.parse(result.out);
        if (!Array.isArray(entries)) throw new Error("Could not read the recovery inventory.");
        view.rows = entries;
        view.error = null;
        view.loaded = true;
      } catch (err) { view.error = err.message; }
      cx.notify();
    });
  }

  recover(rows, cx) {
    const view = this.dashboard;
    if (!rows.length || view.busy || view.error || !localSpace() || (view.pending && view.pending !== rows)) return;
    if (!view.pending && (rows.length > 1 || rows[0].action === "forget" || rows[0].warning)) {
      view.pending = rows;
      cx.notify();
      return;
    }
    view.busy = true;
    // A poll started before this action must not replace the new inventory.
    view.fetching = null;
    view.pending = null;
    view.results = [];
    view.total = rows.length;
    cx.notify();
    cx.spawn(async (cx) => {
      await runRecovery(rows, engine, localSpace, (row, text, ok) => {
        view.results.push({ address: row.address, text, ok });
        cx.notify();
      });
      view.busy = false;
      view.rows = [];
      view.loaded = false;
      this.loadRecovery(cx);
      cx.notify();
    });
  }

  recoveryPanel(t) {
    const view = this.dashboard;
    const { rows, filter, busy, pending, results } = view;
    const disabled = busy || !!view.error || !localSpace();
    const back = button(t, "recovery-back", pending ? "Cancel" : "Back", (_e, cx) => this.backFromRecovery(cx), { small: true, disabled: busy });
    const top = h_flex().items_center().gap(8).px(20).pb(12).child(back);
    const body = v_flex().id(pending ? "confirm-scroll" : "recovery-scroll").min_h(0)
      .max_h(listMaxH(82) ?? 450).overflow_y_scroll().px(20).pb(16).gap(6);
    let filters;
    if (!localSpace()) body.child(hint(t, "Switch to a local space to manage these sessions.", t.ansi3));
    if (pending) {
      const forget = pending[0].action === "forget";
      const verb = GROUPS[pending[0].group].verb;
      top.child(div().flex_1().text_color(t.foreground).child(`${verb} ${pending.length} session${pending.length === 1 ? "" : "s"}?`))
        .child(button(t, "recovery-confirm", verb, (_e, cx) => this.recover(pending, cx), { small: true, kind: "solid", disabled }));
      body.child(hint(t, forget ? "Remove these records from Revive. Terminals, conversations and snapshots stay intact."
        : "Send resume commands to these terminals with their saved flags."));
      for (const row of pending) body.child(this.recoveryRow(t, row, true));
    } else {
      const select = (group, label) => button(t, `filter-${group ?? "all"}`, label, (_e, cx) => {
        view.filter = group;
        cx.notify();
      }, { small: true, kind: group === filter ? "solid" : "outline" });
      top.child(div().flex_1().text_size(12).text_color(t.muted).child(busy ? `Processed ${results.length} of ${view.total}` : "Local sessions"))
        .child(button(t, "recovery-refresh", "Refresh", (_e, cx) => this.loadRecovery(cx), { small: true, hint: "R", disabled: busy || !!view.fetching }));
      filters = h_flex().flex_wrap().gap(6).px(20).py(10).child(select(null, `All ${rows.length}`));
      if (view.error) body.child(hint(t, view.error, t.ansi1));
      if (results.length) {
        const sent = results.filter(r => r.ok).map(r => r.address);
        if (sent.length) body.child(hint(t, `${results.find(r => r.ok).text} · ${sent.join(", ")}`, t.ansi2));
        for (const r of results) if (!r.ok) body.child(hint(t, `${r.address} · ${r.text}`, t.ansi1));
      }
      for (const [group, { name, color, verb }] of Object.entries(GROUPS)) {
        const members = rows.filter(row => row.group === group);
        filters.child(select(group, `${name} ${members.length}`));
        if (!members.length || (filter && filter !== group)) continue;
        const batch = recoveryBatch(members, group);
        body.child(h_flex().items_center().gap(8).pt(6)
          .child(div().size(7).rounded(4).bg(color(t)))
          .child(div().flex_1().font_semibold().text_size(12).text_color(color(t)).child(name))
          .when(batch.length > 1, el => el.child(button(t, `batch-${group}`, `${verb} ${batch.length}…`,
            (_e, cx) => this.recover(batch, cx), { small: true, disabled }))));
        for (const row of members) body.child(this.recoveryRow(t, row, false, disabled));
      }
      if (!view.error && !rows.some(row => !filter || row.group === filter)) {
        body.child(this.emptyCard(t, !view.loaded ? "Checking sessions…" : filter ? `No ${GROUPS[filter].name.toLowerCase()} sessions` : "No sessions remembered yet",
          filter ? "Choose All to see every group." : null));
      }
    }
    return v_flex().child(top).child(div().h(1).bg(t.border))
      .when(!!filters, panel => panel.child(filters))
      .child(div().relative().min_h(0).flex_shrink(1).child(body)
        .child(Scrollbar.vertical(pending ? "confirm-scroll" : "recovery-scroll").absolute().inset_0()));
  }

  recoveryRow(t, row, confirming, disabled = false) {
    const { address, rec, where, group, reason, warning, action } = row;
    const folder = tilde(rec.cwd ?? rec.cwdRefused);
    const text = (value) => div().truncate().text_size(11.5).text_color(t.muted).child(value);
    return v_flex().gap(5).p(10).rounded(9).bg(t.raised)
      .child(h_flex().gap(10).items_center()
        .child(this.agentTile(t, rec.agent, 28))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().truncate().font_medium().text_size(12.5).text_color(t.foreground)
            .child(`${AGENTS[rec.agent]?.name ?? "Unknown agent"} · ${shortId(rec.session)} · ${address}`))
          .child(text([where, folder].filter(Boolean).join(" · ") || address)))
        .when(!confirming, el => el.child(button(t, `focus-${row.key}`, "Focus", () => {
          this.close();
          run("pane.focus", { terminal: address });
        }, { small: true, kind: "ghost", disabled: this.dashboard.busy || !localSpace() })))
        .when(!confirming && !!action, el => el.child(button(t, `recover-${address}`, GROUPS[group].verb,
          (_e, cx) => this.recover([row], cx), { small: true, disabled, kind: action === "forget" ? "outline" : "solid" }))))
      .child(hint(t, reason, GROUPS[group].color(t)))
      .when(!!warning, el => el.child(hint(t, warning, t.ansi3)))
      .when(confirming && action === "resume" && rec.flags.length > 0, el => el.child(flagChips(t, rec.flags)));
  }

  key(e, cx) {
    const entry = this.current();
    const k = e.key;
    // Typing in a text area reaches here too: then only Esc does anything, which leaves the text.
    if (this.page === "messages") {
      if (k === "escape") {
        cx.stop_propagation();
        if (this.typing) { this.areas[this.typing]?.blur(); this.handle.focus(); }
        else this.back(cx);
      // A held key repeats: only a second, separate press confirms the send.
      } else if (k === "s" && !this.typing && !e.is_held) this.sendPre(cx);
      return;
    }
    if (this.worktreeView) {
      if (k === "escape") {
        cx.stop_propagation();
        this.backFromWorktree(cx);
      }
      return;
    }
    if (k === "escape") {
      cx.stop_propagation();
      if (this.dashboard) this.backFromRecovery(cx);
      else if (this.deleteId && !this.snapshotBusy) { this.deleteId = null; cx.notify(); }
      else if (this.snapshotView) this.backFromSnapshot(cx);
      else this.close();
      return;
    }
    if (this.snapshotView) {
      if (k === "r") this.refreshSnapshots(cx);
      return;
    }
    if (k === "r") { this.load(cx); return; }
    if (this.dashboard) return;
    if (k === "m") { this.openMessages(cx); return; }
    if (k === "w" && !this.busy) { this.previewWorktree(entry, cx); return; }
    if (!entry?.rec) return;
    if (entry.state === "running" && canFork(entry.rec.agent)) {
      if (k === "f") this.fork(entry, "right", cx);
      else if (k === "d") this.fork(entry, "down", cx);
      else if (k === "t") this.fork(entry, "tab", cx);
    } else if (k === "enter" && NEEDS_YOU.has(entry.state) && !unresumable(entry.rec)) this.resume(entry, cx);
  }

  // ── drawing ──

  sessionSummary(t) {
    const running = this.entries.filter(e => e.state === "running" || (!e.rec && e.live)).length;
    const attention = this.entries.filter(e => NEEDS_YOU.has(e.state)).length;
    if (this.dashboard) return hint(t, "Recovery Dashboard", t.muted);
    if (this.loading || (!running && !attention)) return hint(t, this.loading ? "Checking sessions…" : "Agent sessions", t.muted);
    const item = (color, text) => h_flex().gap(6).items_center()
      .child(div().size(6).rounded(3).bg(color)).child(text);
    return h_flex().gap(12).items_center().text_size(12).text_color(t.muted)
      .when(!!running, el => el.child(item(t.ansi2, `${running} running`)))
      .when(!!attention, el => el.child(item(t.ansi3, `${attention} ${attention === 1 ? "needs" : "need"} attention`)));
  }

  header(t) {
    const busy = this.busy || this.snapshotBusy;
    if (this.page === "messages") return h_flex().items_center().px(20).py(18)
      .child(div().flex_1().text_size(14).font_medium().text_color(t.foreground).child("Reboot messages"))
      .child(button(t, "messages-back", "Back", (_e, cx) => this.back(cx), { kind: "outline", small: true, hint: "Esc" }));
    const canClose = !this.dashboard?.busy && !this.snapshotBusy;
    return h_flex().flex_none().items_center().gap(12).px(20).py(18)
      .child(div().size(38).flex_none().rounded(11).bg(alpha(t.accent, "20")).flex().items_center().justify_center()
        .child(icon("logo", 22, t.accent)))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().gap(8).items_center()
          .child(div().text_size(16).font_semibold().text_color(t.foreground).child("Revive"))
          .child(div().px(6).py(1).rounded(5).bg(t.raised).border_1().border_color(t.border)
            .font_family(MONO).text_size(10.5).text_color(t.muted).child("v" + VERSION)))
        .child(this.sessionSummary(t)))
      .when(!this.dashboard, row => row.child(h_flex().items_center().gap(8)
        .child(button(t, "recovery-open", "Recovery", (_e, cx) => this.showRecovery(cx),
          { small: true, icon: "pulse", disabled: busy }))
        .child(button(t, "snapshot-list", "Snapshots", (_e, cx) => this.showSnapshots(cx),
          { small: true, icon: "layers", disabled: busy || this.snapshotView === "list" }))))
      .child(h_flex().id("close").size(28).rounded(7).items_center().justify_center()
        .accessibility_label("Close Revive").tooltip(this.dashboard || this.snapshotView ? "Close Revive" : "Close Revive (Esc)")
        .when(canClose, el => el.cursor_pointer().hover(s => s.bg(t.hover)))
        .on_click(() => { if (canClose) this.close(); })
        .child(icon("close", 16, t.muted)));
  }


  /**
   * The sessions Revive brought back lately (after a reboot or a core
   * restart, or a Resume here), so what it did doesn't go unseen. Dismiss
   * hides that batch for good.
   */
  cameBackStrip(t, back) {
    const n = back.list.length;
    const named = back.list.slice(0, 3).map((e) => `${AGENTS[e.rec.agent]?.name ?? e.rec.agent} in ${e.where ?? e.address}`);
    const more = n > 3 ? ` and ${n - 3} more` : "";
    return h_flex().flex_none().mx(20).mb(14).px(14).py(12).gap(12).items_center().rounded(12)
      .bg(alpha(t.ansi2, "1f")).border_1().border_color(alpha(t.ansi2, "59"))
      .child(div().size(28).flex_none().rounded(8).bg(alpha(t.ansi2, "24")).flex().items_center().justify_center()
        .child(icon("logo", 15, t.ansi2)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(8).items_center()
          .child(div().text_size(13).font_semibold().text_color(t.foreground)
            .child(n === 1 ? "1 session came back" : `${n} sessions came back`))
          .child(div().text_size(12).text_color(t.dim).child(ago(back.latest))))
        .child(div().truncate().text_size(11.5).text_color(t.muted).child(named.join(", ") + more)))
      .child(link(t, "came-back-dismiss", "Dismiss", (_e, cx) => { setShared(CAME_BACK_SEEN, back.latest); cx.notify(); }));
  }

  /**
   * A newer release, when there is one: what to ask the agent, since an added
   * mod can't update itself (see lib/update.js).
   */
  updateStrip(t, latest) {
    return v_flex().flex_none().mx(20).mb(14).px(14).py(12).gap(10).rounded(12)
      .bg(alpha(t.accent, "12")).border_1().border_color(alpha(t.accent, "47"))
      .child(h_flex().gap(10).items_center()
        .child(icon("download", 16, t.accent))
        .child(div().text_size(13).font_semibold().text_color(t.foreground).child(`Revive ${latest.tag} is out`))
        .child(div().text_size(12).text_color(t.dim).child(`you have ${VERSION}`))
        .child(div().flex_1())
        .child(link(t, "update-stop", "Stop checking", (_e, cx) => { this.update.stop(); cx.notify(); })))
      .child(h_flex().gap(8).items_center().px(10).py(8).rounded(8).bg(t.background).border_1().border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(11).text_color(t.foreground).child(PROMPT))
        .child(button(t, "update-copy", "Copy", (_e, cx) => {
          cx.write_to_clipboard(PROMPT);
          notify({ title: "Copied", body: PROMPT, level: "success", timeout: 2500 });
        }, { kind: "solid", icon: "copy", small: true })))
      .child(h_flex().gap(14).items_center()
        .child(div().text_size(11.5).text_color(t.dim).child("Paste it to your agent."))
        .child(div().flex_1())
        .child(link(t, "update-notes", "What changed", (_e, cx) => cx.open_url(latest.url ?? RELEASES), t.accent))
        .child(link(t, "update-later", "Later", (_e, cx) => { this.update.dismiss(latest.tag); cx.notify(); }, t.muted)));
  }

  /** A dashed card for a terminal with nothing to show. */
  emptyCard(t, title, text) {
    return h_flex().gap(12).items_center().px(16).py(14).rounded(12).border_1().border_dashed().border_color(t.border)
      .child(icon("terminal", 18, t.dim))
      .child(v_flex().gap(2).min_w(0)
        .child(div().text_size(12.5).text_color(t.muted).child(title))
        .when(Boolean(text), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(text))));
  }

  focusedCard(t) {
    const entry = this.current();
    if (this.focus?.includes("/")) return this.emptyCard(t, "The focused terminal is on another machine", "Revive works on this computer for now.");
    if (!entry?.rec && AGENTS[entry?.live]) return this.unrecordedCard(t, entry);
    if (!entry?.rec) {
      return this.loading ? this.emptyCard(t, "Looking…", null)
        : this.emptyCard(t, "No agent in this terminal", "Start one here and Revive remembers it from its first message.");
    }
    const { rec, state } = entry;
    const agent = AGENTS[rec.agent];
    const running = state === "running";
    const forks = canFork(rec.agent);
    const blocked = running && forks ? unforkable(rec) : null;
    const empty = running && (entry.forkable === false || Boolean(blocked));
    // Resume by hand that the engine would refuse: why, and what to run instead.
    const stuck = NEEDS_YOU.has(state) ? unresumable(rec) : null;
    const byHand = stuck?.needs ? needsCommand(rec, { dialect: onWindows() ? "pwsh" : "posix" }) : null;
    // Not recorded when it started, and a session the engine can find for
    // sure (Claude Code, Codex): Remember records it. No message yet: nothing to remember.
    const remembers = Boolean(entry.unrecorded) && entry.rememberable != null;
    const rememberable = remembers && entry.rememberable && entry.forkable !== false;
    const worktreeReason = !running ? "Fork into Worktree requires a running session."
      : !localSpace() ? "Switch to a local space to fork into a worktree."
      : entry.worktree?.reason ?? (!entry.worktree?.id && !entry.worktree?.review
        ? "Worktree preview unavailable. Refresh to check again." : null);
    const notes = [
      entry.unrecorded && !remembers ? "This session isn't remembered for automatic recovery." : null,
      running && !forks ? `${agent?.name ?? rec.agent} can't fork a session.` : null,
<<<<<<< ours
      forks && empty ? (blocked ?? (remembers ? NO_MESSAGE_UNRECORDED : NO_MESSAGE)) : null,
=======
      agent?.worktreeFork ? worktreeReason : null,
      forks && empty ? blocked ?? (remembers ? NO_MESSAGE_UNRECORDED : NO_MESSAGE) : null,
>>>>>>> theirs
      remembers && !entry.rememberable && entry.forkable !== false ? `Revive can't remember it: ${entry.rememberWhy}.` : null,
      stuck?.folder ? `Its folder ${tilde(stuck.folder)} is missing, not yours, or writable by others, so it isn't resumed here.` : null,
      stuck?.needs ? `It ran with ${stuck.needs.join(", ")}, which Revive doesn't carry. ${stuck.needs.some((n) => !n.startsWith("-")) ? "Set it in a shell" : "Fill in the folder"} and run:` : null,
    ].filter(Boolean);
    const branch = entry.worktree?.branch;
    return v_flex().gap(13).p(16).rounded(12).bg(t.raised).border_1().border_color(alpha(t.accent, "66"))
      .child(h_flex().gap(12).items_center()
        .child(this.agentTile(t, rec.agent, 40))
        .child(v_flex().flex_1().min_w(0).gap(4)
          .child(h_flex().min_w(0).gap(9).items_center()
            .child(div().flex_none().text_size(15).font_semibold().text_color(t.foreground).child(agent?.name ?? rec.agent))
            .child(div().flex_none().text_size(11).font_family(MONO).text_color(t.muted).child(shortId(rec.session)))
            .when(!!branch, row => row.child(h_flex().min_w(0).items_center().gap(6).rounded(6).px(8).py(2).bg(alpha(t.accent, "16"))
              .child(icon("branch", 13, t.accent))
              .child(div().truncate().font_family(MONO).text_size(11).text_color(t.accent).tooltip(branch)
                .child(branch === "HEAD" ? "Detached HEAD" : branch)))))
          .when(!!rec.cwd, el => el.child(pathLine(t, rec.cwd))))
        .child(status(t, state)))
      .when(!!rec.flags?.length, el => el.child(flagChips(t, rec.flags)))
      .when(notes.length > 0, el => el.child(v_flex().gap(4).children(notes.map(n => hint(t, n, t.muted)))))
      .when(Boolean(byHand), el => el.child(div().px(10).py(8).rounded(8).bg(t.background).border_1().border_color(t.border)
        .font_family(MONO).text_size(10.5).text_color(t.foreground).child(byHand)))
      .when(running && forks, el => el.child(this.forkActions(t, entry, empty)))
      .when(NEEDS_YOU.has(state), el => el.child(h_flex().gap(8).flex_wrap()
        .child(button(t, "resume-here", this.action === "resume" ? "Resuming…" : "Resume", (_e, cx) => this.resume(entry, cx),
          { kind: "solid", icon: "logo", hint: "↵", disabled: this.busy || Boolean(stuck) }))
        .when(Boolean(byHand), row => row.child(button(t, "copy-command", "Copy command", (_e, cx) => {
          cx.write_to_clipboard(byHand);
          notify({ title: "Copied", body: byHand, level: "success", timeout: 2500 });
        }, { icon: "copy" })))))
      .when(remembers, el => el.child(divider(t)).child(h_flex().gap(12).items_center()
        .child(div().flex_1().min_w(0).child(hint(t, entry.native
          ? nativeSessionNote(entry)
          : "Remember this session to recover it after a restart.", t.muted)))
        .child(button(t, "remember-here", this.action === "remember" ? "Remembering…" : "Remember", (_e, cx) => this.remember(entry, cx),
          { small: true, icon: "bookmark", disabled: this.busy || !rememberable }))));
  }

  forkActions(t, entry, blocked) {
    const action = (place, label, key) => button(t, "fork-" + place, this.checking === place ? "Checking…" : label,
      (_e, cx) => this.fork(entry, place, cx),
      { kind: place === "right" ? "solid" : "outline", icon: "fork-" + place, hint: key, disabled: blocked || this.busy })
      .px(10).gap(7);
    const showWorktree = AGENTS[entry.rec.agent]?.worktreeFork || entry.worktree?.id;
    const worktreeDisabled = this.busy || !entry.worktree?.id || !localSpace();
    return h_flex().gap(8).items_center().flex_wrap()
      .child(action("right", "Fork right", "F"))
      .child(action("down", "Below", "D"))
      .child(action("tab", "New tab", "T"))
      .when(!!showWorktree && (!entry.worktree?.review || !!entry.worktree?.id), row => row.child(
        button(t, "fork-worktree", "Fork into Worktree", (_e, cx) => this.previewWorktree(entry, cx, false),
          { icon: "branch", hint: worktreeDisabled ? null : "W", disabled: worktreeDisabled }).px(10).gap(7)));
  }

  /** An active agent whose conversation couldn't be identified. */
  unrecordedCard(t, entry) {
    const agent = AGENTS[entry.live];
    const why = entry.live === "codex"
      ? "Send a first message and refresh. With the shared daemon, Revive needs a matching Herdr Core resume record."
      : ["copilot", "agy"].includes(entry.live)
        ? "Send a first message to record the session, then refresh."
        : entry.live === "grok"
          ? "Grok records sessions through Claude Code hooks. Start a session in a trusted folder."
          : "Start a new session after installing Revive to enable recovery.";
    return panelCard(t)
      .child(h_flex().gap(12).items_center()
        .child(this.agentTile(t, entry.live, 40))
        .child(v_flex().flex_1().min_w(0).gap(4)
          .child(div().text_size(15).font_semibold().text_color(t.foreground).child(agent.name))
          .when(!!entry.folder, el => el.child(pathLine(t, entry.folder))))
        .child(badge(t.ansi3, "Not recorded")))
      .child(hint(t, why, t.muted));
  }

  focusedHeading(t, entry) {
    const where = [entry?.where, entry?.address].filter(Boolean).join("  ·  ");
    return section(t, "FOCUSED TERMINAL")
      .when(!!where, row => row.child(div().flex_1().min_w(0).text_right().truncate()
        .text_size(11.5).text_color(t.muted).tooltip(where).child(where)));
  }

  sessionGroup(t, entries, needs, continueCol) {
    const list = v_flex().flex_none().rounded(11).border_1().border_color(needs ? alpha(t.ansi3, "55") : t.border)
      .bg(needs ? alpha(t.ansi3, "0b") : t.raised);
    for (const [i, entry] of entries.entries()) {
      if (i) list.child(divider(t).mx(12));
      list.child(this.row(t, entry, (needs ? "n" : "r") + i, continueCol));
    }
    return v_flex().flex_none()
      .child(section(t, needs ? "NEEDS ATTENTION" : "OTHER SESSIONS", entries.length, needs ? t.ansi3 : t.muted))
      .child(list);
  }


  row(t, entry, i, continueCol = false) {
    const { rec, state } = entry;
    const agent = AGENTS[rec.agent];
    const needs = NEEDS_YOU.has(state);
    return h_flex().id(`row-${i}`).h(58).px(13).gap(12).items_center().rounded(10).cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click(() => { this.close(); run("pane.focus", { terminal: entry.address }); })
      .child(this.agentTile(t, rec.agent, 32))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(8).items_center()
          .child(div().text_size(13).font_semibold().text_color(t.foreground).child(agent?.name ?? rec.agent))
          .child(div().text_size(10.5).font_family(MONO).text_color(t.dim).child(shortId(rec.session))))
        .child(div().truncate().text_size(11.5).text_color(t.muted)
          .child([entry.where ?? tilde(rec.cwd) ?? entry.address, rec.resumed ? `resumed ${ago(rec.resumed)}` : null].filter(Boolean).join(" · "))))
      .child(status(t, state))
      .when(!entry.unrecorded && canRestore(rec.agent), (el) => el.child(h_flex().flex_none().gap(8).items_center()
        .child(div().text_size(11.5).text_color(t.dim).child("Continue"))
        .child(toggle(t, `restore-${i}`, Boolean(rec.restore), (_e, cx) => this.setRestore(entry, !rec.restore, cx)))))
      .when(continueCol && !entry.unrecorded && !canRestore(rec.agent), (el) => el.child(h_flex().flex_none().gap(8).items_center().invisible()
        .child(div().text_size(11.5).child("Continue"))
        .child(div().flex_none().w(32).h(18))))
      .when(!entry.unrecorded, (el) => el.child(h_flex().flex_none().gap(8).items_center()
        .child(div().text_size(11.5).text_color(t.dim).child("Auto"))
        .child(toggle(t, `auto-${i}`, Boolean(rec.auto), (_e, cx) => this.setAuto(entry, !rec.auto, cx)))))
      .when(Boolean(entry.unrecorded), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(entry.native ? "Herdr Core" : "not remembered")))
      .when(Boolean(entry.unrecorded) && Boolean(entry.rememberable), (el) => el
        .child(button(t, `remember-${i}`, "Remember", (_e, cx) => this.remember(entry, cx), { kind: "ghost", small: true, disabled: this.busy })))
      .when(needs, (el) => el.child(button(t, `resume-${i}`, "Resume", (_e, cx) => this.resume(entry, cx), { kind: "solid", small: true, hint: null, disabled: this.busy || Boolean(unresumable(rec)) })));
  }

  /** Nothing remembered anywhere and no agent in the focused terminal. */
  emptyState(t) {
    const s = this.setup ?? {};
    const installed = Object.keys(AGENTS).filter((k) => s[k] !== null && s[k] !== undefined);
    const shown = installed.slice(0, 4);
    return v_flex().items_center().gap(16).px(42).py(32)
      .child(div().size(52).rounded(16).bg(alpha(t.accent, "18")).border_1().border_color(alpha(t.accent, "30")).flex().items_center().justify_center()
        .child(icon("terminal", 24, t.accent)))
      .child(v_flex().items_center().gap(6)
        .child(div().text_size(16).font_semibold().text_color(t.foreground).child("No sessions yet"))
        .child(div().text_size(12.5).line_height(1.5).text_color(t.muted).text_center()
          .child("Start an agent in a local terminal and send a message. Your sessions will appear here for recovery, snapshots and forks.")))
      .when(shown.length > 0, (el) => el.child(h_flex().gap(8).items_center().flex_wrap().justify_center()
        .children(shown.map((k) => h_flex().gap(6).items_center().h(26).px(9).rounded(13).bg(t.raised).border_1().border_color(t.border)
          .child(this.agentTile(t, k, 16)).child(div().text_size(11.5).text_color(t.muted).child(AGENTS[k].name))))
        .when(installed.length > shown.length, (row) => row.child(div().text_size(11.5).text_color(t.dim).child(`+${installed.length - shown.length} more`)))));
  }

  /** Setup status and a refresh action that also works before any sessions exist. */
  footer(t) {
    const s = this.setup;
    // Reboot messages are for every agent, not one session: the way there stays in the footer,
    // with a dot while the post-reboot message is on.
    const messagesKey = button(t, "open-messages", "Reboot messages", (_e, cx) => this.openMessages(cx),
      { kind: "ghost", small: true, hint: "M" })
      .when(Boolean(this.msgs?.postOn), (el) => el.child(div().size(6).rounded(3).bg(t.ansi2)));
    const refresh = button(t, "refresh", "Refresh", (_e, cx) => this.load(cx),
      { kind: "ghost", small: true, icon: "refresh", hint: "R", disabled: this.busy || this.loading });
    const bar = h_flex().flex_none().gap(12).items_center().px(20).py(11).border_t_1().border_color(t.border);
    if (!s) return bar.child(div().flex_1()).child(messagesKey).child(refresh);

    const shells = Object.entries(s.shell ?? {}).filter(([, on]) => on).map(([name]) => name);
    // One entry per agent: true, false, or null when that agent isn't installed.
    const agents = Object.keys(AGENTS).filter((k) => s[k] !== null && s[k] !== undefined);
    const missing = [
<<<<<<< ours
      ...agents.filter((k) => !s[k]).map((k) => (k === "pi" || k === "omp" ? `${AGENTS[k].name} extension missing` : k === "muse" ? `${AGENTS[k].name} plugin missing` : k === "opencode" ? "OpenCode plugin missing" : `${AGENTS[k].name} hooks missing`)),
=======
      ...agents.filter((k) => !s[k]).map((k) => (k === "pi" || k === "omp" ? `${AGENTS[k].name} extension missing` : k === "muse" || k === "opencode" ? `${AGENTS[k].name} plugin missing` : `${AGENTS[k].name} hooks missing`)),
>>>>>>> theirs
      ...(shells.length ? [] : ["shell block missing"]),
    ];
    if (!missing.length) {
      const configured = [...agents.map(k => AGENTS[k].name), ...shells];
      return bar.child(h_flex().flex_1().min_w(0).gap(8).items_center().tooltip(configured.join(", "))
        .child(icon("check", 15, t.ansi2))
        .child(div().text_size(12).font_medium().text_color(t.foreground).child("Ready"))
        .child(div().truncate().text_size(11.5).text_color(t.muted)
          .child([`${agents.length} agent${agents.length === 1 ? "" : "s"}`, ...shells].join("  ·  "))))
        .child(messagesKey).child(refresh);
    }

    return bar.py(12).border_color(alpha(t.ansi3, "40")).bg(alpha(t.ansi3, "12"))
      .child(icon("alert", 16, t.ansi3))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().text_size(12).font_medium().text_color(t.foreground).child("Setup isn't complete"))
        .child(div().truncate().text_size(11.5).text_color(t.muted).tooltip(missing.join(" · ")).child(missing.join(" · "))))
      .child(messagesKey).child(refresh)
      .child(button(t, "install", this.action === "install" ? "Installing…" : "Install", (_e, cx) => this.install(cx), { kind: "solid", small: true, disabled: this.busy }));
  }

  /** A message's text area, in a frame that shows when it has the keyboard. */
  messageBox(t, k, dim = false) {
    const area = this.areas[k];
    return div().id(`message-${k}`).w_full().px(10).py(8).rounded(8).bg(t.background).border_1()
      .border_color(this.typing === k ? t.accent : t.border).cursor_text()
      .when(dim, (el) => el.opacity(0.55))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(area ? Textarea.new(area).w_full().text_size(12.5).text_color(t.foreground) : div().h(54));
  }

  messagesPage(t) {
    const m = this.msgs;
    const differs = (k) => Boolean(m) && m[k] !== m.defaults?.[k];
    const resetLink = (k) => link(t, `reset-${k}`, "Reset to default", (_e, cx) => this.resetMessage(k, cx));
    const text = this.areas.pre?.value();
    const canSend = text?.trim() && text === m?.pre;
    const label = this.action === "broadcast" ? "Sending…" : this.confirmSend ? "Again to send" : "Send to all agents";
    // A height of its own, as the other panels have: two tall text areas and
    // a long list of agents not reached can outgrow the window. The note (what
    // a send reached) scrolls with them, so it can be as long as it needs.
    return v_flex().id("revive-messages").px(20).pt(2).pb(16)
      .max_h(listMaxH(0) ?? 440).overflow_y_scroll()
      .child(section(t, "BEFORE A REBOOT"))
      .child(hint(t, "Typed into every agent running on this computer when you send it, as if you had. Agents Herdr sees waiting on a question are skipped."))
      .child(div().mt(10).child(this.messageBox(t, "pre")))
      .child(h_flex().mt(10).gap(12).items_center()
        .when(differs("pre"), (el) => el.child(resetLink("pre")))
        .child(div().flex_1())
        .child(button(t, "send-pre", label, (_e, cx) => this.sendPre(cx), { kind: "solid", small: true, hint: "S", disabled: this.busy || !canSend })))
      // The switch turns the whole section on, so it sits on the section's title, as Auto does on a session's row.
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().child(section(t, "AFTER A REBOOT")))
        .child(div().mt(10).text_size(11.5).text_color(m?.postOn ? t.foreground : t.dim).child(m?.postOn ? "Sends after a reboot" : "Off"))
        .child(div().mt(10).child(toggle(t, "post-on", Boolean(m?.postOn), (_e, cx) => { if (m) this.changeMessages(["--post-on", m.postOn ? "off" : "on"], cx); }))))
      .child(hint(t, "Only on automatic resumes after a machine reboot. Claude Code, Codex, Cursor and Antigravity CLI receive it as the first prompt."))
      .child(div().mt(10).child(this.messageBox(t, "post", !m?.postOn)))
      .when(differs("post"), (el) => el.child(h_flex().mt(10).child(resetLink("post"))))
      .when(Boolean(this.note), (el) => el.child(div().flex_none().mt(14).px(10).py(8).rounded(8).text_size(11.5)
        .bg(alpha(this.note.level === "error" ? t.ansi1 : t.foreground, "14"))
        .text_color(this.note.level === "error" ? t.ansi1 : t.muted).child(this.note.text)));
  }

  // The host only materializes eager children during check. Build the other
  // panels alongside home with local sample data and no engine requests.
  checkPanels(t) {
    const sample = Object.create(this);
    const rec = { agent: "codex", session: "sample", cwd: "/project", flags: [] };
    const snapshot = { id: "example", name: "Example", created: 0, entries: [rec] };
    sample.entries = [{ address: "t1", rec }];
    sample.snapshots = [{ ...snapshot, count: 1 }];
    sample.snapshotView = "list";
    const list = sample.snapshotPanel(t);
    sample.snapshotView = "name";
    sample.snapshotName = this.checkName;
    const name = sample.snapshotPanel(t);
    sample.snapshotView = "detail";
    sample.snapshot = snapshot;
    sample.deleteId = snapshot.id;
    sample.snapshotResults = ["pending"];
    sample.snapshotTokens = ["example"];
    sample.worktreeView = {
      branch: this.checkBranch,
      preview: {
        root: rec.cwd, branch: "main", commit: "12345678", target: "/fork", folder: "/fork",
        changes: { staged: 1, unstaged: 0, untracked: 0 },
      },
    };
    return [this.messagesPage(t), list, name, sample.snapshotPanel(t), sample.worktreePanel(t)];
  }

  render(_cx) {
    const t = theme();
    if (this.worktreeView) return v_flex().id("revive").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().bg(t.popover).child(this.worktreePanel(t));
    if (this.dashboard) return v_flex().id("revive").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().bg(t.popover).child(this.header(t)).child(this.recoveryPanel(t));
    if (this.snapshotView) return v_flex().id("revive").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().bg(t.popover).child(this.header(t)).child(this.snapshotPanel(t));
    if (this.page === "messages") {
      return v_flex().id("revive").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
        .w_full().bg(t.popover)
        .child(this.header(t))
        .child(div().flex_none().h(1).bg(t.border))
        .child(this.messagesPage(t));
    }
    const others = this.entries.filter((e) => e.rec && e.address !== this.focus);
    const needs = others.filter((e) => NEEDS_YOU.has(e.state));
    const rest = others.filter((e) => !NEEDS_YOU.has(e.state));
    const mine = this.current();
    const savedWorktree = mine?.worktree?.review;
    const nothing = !this.loading && !others.length && !mine?.rec && !savedWorktree && !AGENTS[mine?.live] && !this.focus?.includes("/");
    const latest = this.update?.available() ?? null;
    const back = cameBack(this.entries, { seen: shared(CAME_BACK_SEEN) });
    const listH = listMaxH((this.note ? NOTE_H : 0) + (latest ? UPDATE_H : 0) + (back.list.length ? CAME_BACK_H : 0));
    // When an omp row shows Continue, the other rows keep its room, so the states line up.
    const continueCol = [...needs, ...rest].some((e) => !e.unrecorded && canRestore(e.rec.agent));
    return v_flex().id("revive").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .w_full().bg(t.popover)
      .child(this.header(t))
      .when(back.list.length > 0, (el) => el.child(this.cameBackStrip(t, back)))
      .when(Boolean(latest), (el) => el.child(this.updateStrip(t, latest)))
      .child(div().flex_none().h(1).bg(t.border))
      // overflow_y_scrollbar() wraps the area, so its max_h never bounded the part that scrolls:
      // the area itself scrolls, with a Scrollbar laid over it that drives it by id.
      .child(div().relative().min_h(0).flex_shrink(1).child(v_flex().id("revive-scroll").when(listH !== null, (el) => el.max_h(listH)).min_h(0).overflow_y_scroll()
        .when(nothing, (el) => el.child(this.emptyState(t)))
        .when(!nothing, (el) => el.child(v_flex().px(20).pt(2).pb(14)
          .child(this.focusedHeading(t, mine))
          .child(this.focusedCard(t))
          .when(Boolean(savedWorktree) && localSpace(), el => el.child(button(t, "worktree-review", "Review worktree fork",
            (_e, cx) => this.previewWorktree(mine, cx, true), { disabled: this.busy, hint: this.busy || mine.worktree.id ? null : "W" })))
          .when(needs.length > 0, b => b.child(this.sessionGroup(t, needs, true, continueCol)))
          .when(rest.length > 0, b => b.child(this.sessionGroup(t, rest, false, continueCol))))))
        .child(Scrollbar.vertical("revive-scroll").absolute().inset_0()))
      .when(Boolean(this.note), (el) => el.child(div().flex_none().mx(20).mb(12).px(10).py(8).rounded(8).text_size(11.5)
        .bg(alpha(this.note.level === "error" ? t.ansi1 : t.foreground, "14"))
        .text_color(this.note.level === "error" ? t.ansi1 : t.muted).child(this.note.text)))
      .child(this.footer(t))
      .when(checking(), el => el.children(this.checkPanels(t)));
  }
}
