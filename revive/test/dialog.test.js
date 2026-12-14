import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { find, labels, mount } from "./helpers/dialog.js";

register("./helpers/dialog-loader.js", import.meta.url);
const { default: Revive } = await import("../mods/revive/main.js");

const preview = {
  id: "request", branch: "main", commit: "12345678", root: "/repo", suggestedBranch: "topic",
  target: "/fork", folder: "/fork/src", changes: { staged: 1, unstaged: 0, untracked: 2 },
};
const rec = { agent: "codex", session: "first", cwd: "/repo", flags: [] };
const entry = { address: "t1", state: "running", rec, worktree: preview };
const item = { id: "one", name: "Example", count: 3, created: 0 };
const snapshot = { ...item, entries: [rec, { ...rec, session: "second" }, { ...rec, session: "third" }] };

async function list() {
  const ui = mount(Revive, [entry]);
  ui.click("snapshot-list");
  await ui.settle([item]);
  return ui;
}

async function detail(data = snapshot) {
  const ui = await list();
  ui.click("snapshot-one");
  await ui.settle(data);
  return ui;
}

test("check materializes snapshot and worktree panels without running the engine", async () => {
  const { host, get, settle } = mount(Revive, []);
  host.checking = true;
  for (const id of ["revive-scroll", "snapshot-example", "snapshot-save", "confirm-example", "worktree-confirm"]) get(id);
  await settle();
  assert.deepEqual(host.calls, []);
  assert.deepEqual(host.actions, []);
});

test("failed snapshot-show leaves the list usable and explains the failure", async () => {
  const { click, settle, get } = await list();
  click("snapshot-one");
  await settle(new Error("unreadable"));
  assert.match(labels(get("revive-snapshots-list")), /missing, damaged/);
  assert.ok(get("snapshot-one").pointer);
});

test("restore reports requested, pending and failed rows and clears just the pending ticket", async () => {
  const { click, settle, get, host, render } = await detail();
  click("snapshot-restore");
  assert.equal(get("snapshot-restore").pointer, false);
  await settle(
    { ...rec, token: "ticket" }, { argv: ["codex"], folder: rec.cwd, place: "tab" }, {},
    { reason: "pending", pending: "older" }, new Error("unavailable"),
  );
  const rows = get("revive-snapshots-detail").items;
  assert.match(labels(rows[0]), /Open requested.*unconfirmed/);
  assert.match(labels(rows[1]), /still pending.*Clear pending request/);
  assert.match(labels(rows[2]), /Failed.*verify/);
  assert.equal(host.actions.length, 1);
  click("snapshot-clear-1");
  await settle({ status: "released" });
  assert.deepEqual(host.calls.at(-1), ["snapshot-release", "codex", "second", "older"]);
  assert.match(labels(render()), /Open requested.*Reservation cleared.*Failed/);
  assert.equal(find(render(), "snapshot-clear-1"), undefined);
  host.rejectOpen = true;
  click("snapshot-restore");
  await settle(
    { ...rec, token: "retry" }, { argv: ["codex"], folder: rec.cwd, place: "tab" }, {},
    { reason: "already-running" }, { reason: "missing-session" },
  );
  assert.match(labels(render()), /Failed.*rejected.*Running.*Skipped/);
  assert.deepEqual(host.calls.at(-3), ["snapshot-release", "codex", "first", "retry"]);
});

test("worktree submit guards repeated clicks, rechecks changed source and ends in review", async () => {
  const { click, key, settle, get, view, cx, host, render } = mount(Revive, [entry]);
  key("w");
  const confirm = get("worktree-confirm");
  view.worktreeView.branch.submit({}, cx);
  confirm.click({}, cx);
  key("escape");
  assert.equal(get("worktree-back").pointer, false);
  assert.equal(get("worktree-confirm").pointer, false);
  const changed = { ...preview, commit: "87654321" };
  await settle({ changed });
  assert.equal(host.calls.length, 1);
  assert.match(labels(render()), /87654321.*source changed/);
  assert.ok(get("worktree-confirm").pointer);
  click("worktree-confirm");
  await settle({ ...changed, session: rec.session, argv: ["codex"] },
    { session: "child", checkoutMatches: true, text: "Verified fork" });
  assert.deepEqual(host.calls[1], ["worktree-create", "t1", JSON.stringify(changed), "topic"]);
  assert.match(labels(get("revive-worktree-review")), /Verified fork/);
  assert.equal(find(render(), "worktree-confirm"), undefined);
  assert.ok(get("worktree-back").pointer);
  confirm.click({}, cx);
  await settle();
  assert.equal(host.actions.length, 1);
  assert.equal(host.calls.length, 3);
});

test("snapshot views ignore home shortcuts and typing r in the name field", async () => {
  const ui = await list();
  const inert = async (id, keys) => {
    const count = ui.host.calls.length;
    for (const key of keys) ui.key(key);
    await ui.settle();
    assert.ok(ui.get(id));
    assert.equal(ui.host.calls.length, count);
    assert.deepEqual(ui.host.actions, []);
    assert.ok(!ui.host.closed);
  };
  const keys = ["f", "d", "t", "w", "enter"];
  await inert("snapshot-one", keys);
  ui.click("snapshot-new");
  await inert("snapshot-save", [...keys, "r"]);
  ui.key("escape");
  await ui.settle([item]);
  ui.click("snapshot-one");
  await ui.settle(snapshot);
  await inert("snapshot-restore", keys);
  ui.view.entries = [{ ...entry, state: "interrupted" }];
  await inert("snapshot-restore", ["enter"]);
});

test("detail keeps Delete outside the scroller, supports Cancel and Escape, then deletes once", async () => {
  const { render, click, key, settle, get, host, cx } = await detail({
    ...snapshot, entries: Array(40).fill(rec),
  });
  const body = () => get("revive-snapshots-detail");
  const normalHeight = body().heightLimit;
  click("snapshot-delete-one");
  assert.ok(body().scroll);
  assert.ok(get("confirm-one"));
  assert.equal(find(body(), "confirm-one"), undefined);
  assert.ok(body().heightLimit < normalHeight);
  assert.equal(get("snapshot-restore").pointer, false);
  click("keep-one");
  assert.equal(find(render(), "confirm-one"), undefined);
  click("snapshot-delete-one");
  key("escape");
  assert.equal(find(render(), "confirm-one"), undefined);
  assert.ok(get("snapshot-restore").pointer);
  click("snapshot-delete-one");
  const confirm = get("confirm-one");
  confirm.click({}, cx);
  confirm.click({}, cx);
  key("escape");
  assert.equal(get("keep-one").pointer, false);
  await settle(null, []);
  assert.deepEqual(host.calls.slice(2), [["snapshot-delete", "one"], ["snapshot-list"]]);
  assert.match(labels(get("revive-snapshots-list")), /No snapshots yet/);
});

test("snapshot header keeps navigation, protects busy actions and lets Escape step back", async () => {
  const { click, key, settle, get, host, render } = await list();
  assert.match(labels(render()), /Revive.*1 running.*Recovery.*Snapshots/);
  click("snapshot-new");
  assert.ok(get("close").pointer);
  click("snapshot-list");
  await settle([item]);
  click("snapshot-one");
  for (const id of ["close", "snapshot-list", "recovery-open"]) {
    assert.equal(get(id).pointer, false);
    click(id);
  }
  await settle(snapshot);
  assert.ok(get("close").pointer);
  key("escape");
  await settle([item]);
  assert.ok(get("snapshot-one"));
  key("escape");
  assert.ok(get("revive-scroll"));
  assert.ok(!host.closed);
  click("snapshot-list");
  await settle([item]);
  click("recovery-open");
  await settle({ entries: [
    { rec, address: "t1", key: "live", group: "running", reason: "Herdr Core" },
    { rec, address: "t1", key: "old", group: "saved", reason: "Older session" },
  ] });
  assert.ok(get("focus-live"));
  assert.ok(get("focus-old"));
  assert.equal(find(render(), "recover-t1"), undefined);
  key("escape");
  await settle({ entries: [entry] });
  assert.ok(get("revive-scroll"));
  click("snapshot-list");
  await settle([]);
  click("close");
  assert.ok(host.closed);
});

test("opening or saving a snapshot restores dialog focus only after a valid response", async () => {
  const { click, get, settle, host, view } = await list();
  const before = host.focuses;
  click("snapshot-one");
  await settle(null);
  assert.equal(host.focuses, before);
  assert.match(labels(get("revive-snapshots-list")), /missing, damaged/);
  click("snapshot-one");
  await settle(snapshot);
  assert.equal(host.focuses, before + 1);
  click("snapshot-back");
  await settle([item]);
  click("snapshot-new");
  view.snapshotName.set_value("Example");
  click("snapshot-save");
  await settle(null);
  assert.match(labels(get("revive-snapshots-name")), /Couldn't save/);
  assert.equal(view.snapshotName.value(), "Example");
  const naming = host.focuses;
  click("snapshot-save");
  await settle(snapshot);
  assert.equal(host.focuses, naming + 1);
  assert.ok(get("snapshot-restore"));
});

test("R and Refresh reload the active snapshot view, guard busy/delete and recover a missing detail", async () => {
  const { key, get, host, click, settle, render } = await list();
  assert.match(labels(get("snapshot-refresh")), /Refresh.*R/);
  for (const id of ["snapshot-one", "snapshot-restore"]) {
    click("snapshot-delete-one");
    assert.equal(get("snapshot-refresh").pointer, false);
    click("snapshot-refresh");
    key("r");
    await settle();
    assert.ok(get("confirm-one"));
    key("escape");
    key("r");
    assert.equal(get("snapshot-refresh").pointer, false);
    key("r");
    click("snapshot-refresh");
    await settle(id === "snapshot-one" ? [{ ...item, name: "Updated" }] : { ...snapshot, name: "Updated" });
    assert.match(labels(render()), /Updated/);
    if (id === "snapshot-one") {
      click(id);
      await settle(snapshot);
    }
  }
  click("snapshot-refresh");
  await settle(new Error("gone"), []);
  assert.match(labels(get("revive-snapshots-list")), /missing, damaged.*No snapshots/);
  assert.deepEqual(host.calls, [
    ["snapshot-list"], ["snapshot-list"], ["snapshot-show", "one"],
    ["snapshot-show", "one"], ["snapshot-show", "one"], ["snapshot-list"],
  ]);
  click("snapshot-refresh");
  await settle(null);
  assert.match(labels(render()), /Couldn't read local snapshots/);
});

test("W follows worktree availability, explains disabled forks and keeps saved reviews accessible", () => {
  const { get, key, render, view, host, click } = mount(Revive, [entry]);
  assert.match(labels(get("fork-worktree")), /\bW\b/);
  for (const mode of ["busy", "remote", "no preview", "reason"]) {
    view.checking = mode === "busy" ? "right" : null;
    host.remote = mode === "remote";
    view.entries = [{ ...entry, worktree: mode === "no preview" ? {} : mode === "reason" ? { reason: "No Git folder" } : preview }];
    assert.equal(get("fork-worktree").pointer, false);
    assert.doesNotMatch(labels(get("fork-worktree")), /\bW\b/);
    click("fork-worktree");
    key("w");
    assert.ok(!view.worktreeView);
    if (mode === "remote") assert.match(labels(render()), /Switch to a local space/);
    if (mode === "no preview") assert.match(labels(render()), /preview unavailable/);
    if (mode === "reason") assert.match(labels(render()), /No Git folder/);
  }
  view.entries = [{ ...entry, state: "interrupted", worktree: { review: { preview, text: "Saved" } } }];
  assert.match(labels(render()), /requires a running session/);
  assert.match(labels(get("worktree-review")), /\bW\b/);
  key("w");
  assert.match(labels(get("revive-worktree-review")), /Saved/);
});

test("incomplete worktree previews never claim Clean or allow creation by click or submit", async () => {
  const { click, key, host, cx, view, render, get, settle } = mount(Revive, [
    { ...entry, worktree: { ...preview, changes: null } },
  ]);
  key("w");
  assert.match(labels(render()), /counts unavailable/);
  assert.doesNotMatch(labels(render()), /Clean/);
  assert.equal(get("worktree-confirm").pointer, false);
  click("worktree-confirm");
  view.worktreeView.branch.submit({}, cx);
  await settle();
  assert.deepEqual(host.calls, []);
  key("escape");
  await settle({ entries: [{ ...entry, worktree: { review: { text: "Check saved checkout" } } }] });
  click("worktree-review");
  assert.match(labels(render()), /Check saved checkout/);
  assert.ok(get("worktree-back").pointer);
});

test("Core sessions qualify for snapshots independently of Remember and fork rechecks identity", async () => {
  const native = { ...entry, native: true, unrecorded: true, forkable: true, pid: 42,
    rememberable: false, rememberWhy: "already remembered" };
  const { host, view, click, key, settle, get, render } = mount(Revive, [native]);
  assert.equal(get("remember-here").pointer, false);
  assert.match(labels(render()), /Codex defaults.*Snapshots include/);
  click("remember-here");
  click("snapshot-list");
  await settle([]);
  assert.ok(get("snapshot-new").pointer);
  view.entries = [{ ...native, native: false }];
  assert.equal(get("snapshot-new").pointer, false);
  key("escape");
  view.entries = [{ ...native, rememberable: true }];
  assert.ok(get("remember-here").pointer);
  key("f");
  assert.match(labels(get("fork-right")), /Checking…/);
  assert.match(labels(get("fork-down")), /Below/);
  assert.doesNotMatch(labels(get("remember-here")), /Remembering/);
  for (const id of ["fork-down", "fork-tab", "fork-worktree", "remember-here", "snapshot-list"]) {
    assert.equal(get(id).pointer, false);
  }
  await settle({ entries: [{ ...native, rec: { ...rec, session: "other" } }] });
  assert.deepEqual(host.calls, [["snapshot-list"], ["list", "--focus", "t1"]]);
  assert.deepEqual(host.actions, []);
  assert.match(labels(render()), /Session changed/);
  key("f");
  await settle({ entries: [native] });
  assert.deepEqual(host.actions, [["terminal.open", {
    argv: ["codex", "fork", rec.session], folder: rec.cwd, place: "right",
  }]]);
});
