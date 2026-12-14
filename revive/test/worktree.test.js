import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { AGENTS } from "../mods/revive/lib/core.js";
import { openWorktreeFork } from "../mods/revive/lib/runtime.js";
import { readWorktreeJournal, writeWorktreeJournal } from "../mods/revive/lib/snapshots.js";
import { createWorktree, inspectWorktree, reconcileWorktree, submitWorktreeOperation } from "../mods/revive/lib/worktree.js";
import { POSIX_HARNESS } from "./helpers/platform.js";

const gitAvailable = spawnSync("git", ["--version"]).status === 0;
const gitTest = { skip: !gitAvailable && "requires Git on PATH" };

function repository(t) {
  const parent = realpathSync.native(mkdtempSync(join(tmpdir(), "revive worktrees ")));
  t.after(() => rmSync(parent, { force: true, recursive: true }));
  const root = join(parent, "source");
  const sub = join(root, "dir with spaces");
  const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  mkdirSync(sub, { recursive: true });
  git(root, "init", "-q", "-b", "main");
  writeFileSync(join(sub, "tracked"), "committed");
  git(root, "add", ".");
  git(root, "-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-qm", "initial");
  return { root, parent, sub, git };
}

const create = (preview, name, cwd = preview.root) =>
  createWorktree(preview, name, id => inspectWorktree(cwd, id));

test("fork uses committed HEAD and preserves a dirty source and relative folder", gitTest, async t => {
  const { root, sub, git } = repository(t);
  writeFileSync(join(sub, "tracked"), "staged");
  git(root, "add", ".");
  writeFileSync(join(sub, "tracked"), "unstaged");
  writeFileSync(join(sub, "untracked"), "local only");
  const status = () => git(root, "status", "--porcelain");
  const before = status();
  const index = readFileSync(join(root, ".git", "index"));
  const preview = await inspectWorktree(sub);
  assert.deepEqual(preview.changes, { staged: 1, unstaged: 1, untracked: 1 });
  assert.equal(preview.branch, "main");
  assert.equal(existsSync(preview.reservation), false);
  const { target, folder } = await create(preview, "new-branch", sub);
  assert.equal(folder, join(target, "dir with spaces"));
  assert.equal(git(target, "branch", "--show-current"), "new-branch");
  assert.equal(git(target, "rev-parse", "HEAD"), preview.commit);
  assert.equal(readFileSync(join(folder, "tracked"), "utf8"), "committed");
  assert.equal(existsSync(join(folder, "untracked")), false);
  assert.equal(git(root, "branch", "--show-current"), "main");
  assert.equal(git(root, "rev-parse", "HEAD"), preview.commit);
  assert.deepEqual(readFileSync(join(root, ".git", "index")), index);
  assert.equal(status(), before);
  assert.equal(readFileSync(join(sub, "tracked"), "utf8"), "unstaged");
  assert.equal(readFileSync(join(sub, "untracked"), "utf8"), "local only");
});

test("linked worktree, detached HEAD and an uncommitted subfolder", gitTest, async t => {
  const { root, parent, git } = repository(t);
  const linked = join(root, "linked");
  git(root, "worktree", "add", "-q", "--detach", linked);
  const untracked = join(linked, "untracked");
  mkdirSync(untracked);
  const preview = await inspectWorktree(untracked);
  assert.equal(preview.branch, "HEAD");
  assert.equal(preview.rootFallback, true);
  assert.equal(preview.folder, preview.target);
  assert.equal(preview.common, (await inspectWorktree(root)).common);
  assert.equal(relative(parent, preview.reservation), `revive-${preview.id}`);
  assert.equal((await create(preview, "from-detached", untracked)).folder, preview.target);
});

test("invalid inputs and a branch collision leave no worktree or reservation", gitTest, async t => {
  const { root, parent, git } = repository(t);
  const preview = await inspectWorktree(root);
  const before = git(root, "worktree", "list", "--porcelain");
  await assert.rejects(inspectWorktree(parent), /not a git repository/i);
  for (const branch of ["--force", "two words", "@{-1}", "refs/heads/..", "main"]) {
    await assert.rejects(create(preview, branch));
    assert.equal(existsSync(preview.reservation), false);
  }
  assert.equal(git(root, "worktree", "list", "--porcelain"), before);
});

test("existing destination and stale confirmation never produce a checkout", gitTest, async t => {
  const { root, git } = repository(t);
  const preview = await inspectWorktree(root);
  mkdirSync(preview.target, { recursive: true });
  writeFileSync(join(preview.target, "owner"), "someone else");
  await assert.rejects(create(preview, "busy"), /already has a destination/);
  assert.equal(readFileSync(join(preview.target, "owner"), "utf8"), "someone else");
  writeFileSync(join(root, "local"), "");
  assert.equal((await create(preview, "stale")).changed.changes.untracked, 1);
  assert.equal(git(root, "branch", "--list", "busy", "stale"), "");
});

test("staging an untracked file invalidates an already dirty preview", gitTest, async t => {
  const { root, git } = repository(t);
  writeFileSync(join(root, "local"), "local");
  const preview = await inspectWorktree(root);
  assert.deepEqual(preview.changes, { staged: 0, unstaged: 0, untracked: 1 });
  git(root, "add", "local");
  const { changed } = await create(preview, "needs-confirmation");
  assert.deepEqual(changed.changes, { staged: 1, unstaged: 0, untracked: 0 });
  assert.equal(existsSync(preview.reservation), false);
  assert.equal(git(root, "branch", "--list", "needs-confirmation"), "");
});

test("only the Codex build verified in Herdr is eligible for a worktree fork", () => {
  assert.deepEqual(Object.keys(AGENTS).filter(agent => AGENTS[agent].worktreeFork?.verifiedInHerdr), ["codex"]);
});

test("reopened journal prevents duplicates after Git checkout and after a tab request", gitTest, async t => {
  const { root, git, parent } = repository(t);
  const previousState = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = join(parent, "state");
  t.after(() => {
    if (previousState === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = previousState;
  });

  for (const [address, boundary] of [["t1", "checkout"], ["t2", "tab"]]) {
    const preview = { ...await inspectWorktree(root), source: address };
    const branch = "interrupted-" + boundary;
    const read = (id) => readWorktreeJournal("test-socket", address, id);
    const write = (record, exclusive) => writeWorktreeJournal("test-socket", address, record, exclusive);
    const context = {
      read, write, reconcile: reconcileWorktree,
      readSource: async () => ({ preview, session: "source-session", argv: ["codex", "fork", "source-session"] }),
    };
    let tabs = 0;
    if (boundary === "checkout") {
      await assert.rejects(submitWorktreeOperation(preview, branch, {
        ...context,
        write(record, exclusive) {
          if (record.stage === "checkout-created") throw new Error("interrupted after Git returned");
          write(record, exclusive);
        },
      }), /interrupted after Git/);
      assert.equal(read().stage, "creating");
    } else {
      const request = await submitWorktreeOperation(preview, branch, context);
      await openWorktreeFork(request, {
        local: () => true,
        open: async () => { tabs++; throw new Error("lost response after accepting tab"); },
      });
      assert.equal(read().stage, "launch-attempted");
    }
    assert.equal(git(preview.target, "rev-parse", "HEAD"), preview.commit);
    const freshPreview = { ...await inspectWorktree(root), source: address };
    const { pending, argv } = await submitWorktreeOperation(freshPreview, "duplicate-" + branch, {
      ...context,
      readSource: () => assert.fail("Reopen must reconcile before reading the source"),
    });
    assert.deepEqual(pending.preview, preview);
    assert.equal(pending.branch, branch);
    assert.equal(pending.session, "source-session");
    assert.match(pending.text, /approved checkout is registered/);
    assert.match(pending.text, boundary === "checkout" ? /No tab request/ : /may have opened a tab/);
    assert.equal(argv, undefined);
    assert.equal(tabs, boundary === "tab" ? 1 : 0);
    assert.equal(existsSync(freshPreview.reservation), false);
    assert.equal(git(root, "branch", "--list", "duplicate-" + branch), "");

    const replacement = { ...await inspectWorktree(root), source: "replacement-" + address };
    const next = await submitWorktreeOperation(replacement, "replacement-" + branch, {
      ...context,
      readSource: async () => ({ preview: replacement, session: "replacement-session", argv: ["codex", "fork", "replacement-session"] }),
    });
    assert.equal(next.session, "replacement-session");
    assert.equal(read().preview.id, replacement.id);
    assert.equal(read(preview.id).stage, boundary === "checkout" ? "creating" : "launch-attempted");
  }
});

test("a symlink reservation leaves its destination intact", { ...gitTest, ...POSIX_HARNESS }, async t => {
  const { root, parent } = repository(t);
  const preview = await inspectWorktree(root);
  const other = join(parent, "other");
  mkdirSync(other);
  symlinkSync(other, preview.reservation, "dir");
  await assert.rejects(create(preview, "linked-reservation"), /already has a destination/);
  assert.equal(existsSync(join(other, "worktree")), false);
});

test("a read-only destination parent leaves the source ref and files alone", { ...gitTest, ...POSIX_HARNESS }, async t => {
  if (process.getuid() === 0) { t.skip("root can write read-only directories"); return; }
  const { root, parent, sub, git } = repository(t);
  const preview = await inspectWorktree(root);
  chmodSync(parent, 0o500);
  try {
    await assert.rejects(create(preview, "permission-denied"), /Couldn't reserve/);
  } finally {
    chmodSync(parent, 0o700);
  }
  assert.equal(git(root, "branch", "--list", "permission-denied"), "");
  assert.equal(readFileSync(join(sub, "tracked"), "utf8"), "committed");
});

test("concurrent requests cannot claim the same branch or replay the same operation", gitTest, async t => {
  const { root, git } = repository(t);
  const previews = await Promise.all([inspectWorktree(root), inspectWorktree(root)]);
  const results = await Promise.allSettled(previews.map(preview => create(preview, "racing")));
  const winner = results.findIndex(result => result.status === "fulfilled");
  assert.ok(winner >= 0);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  await assert.rejects(create(previews[winner], "different-branch"), /already has a destination/);
  const own = await create(await inspectWorktree(root), "independent");
  assert.notEqual(own.target, previews[winner].target);
  assert.equal(git(root, "branch", "--list", "racing", "independent").split("\n").length, 2);
});

test("only independent-session evidence verifies a tab request", async () => {
  const request = { argv: ["codex", "fork", "source"], folder: "/target/sub", target: "/target", branch: "new", session: "source" };
  const opened = [];
  let checks = 0;
  const context = {
    local: () => true, open: async options => opened.push(options), wait: async () => {}, report: () => {},
    status: async (source, folder) => {
      assert.equal(source, request.session);
      assert.equal(folder, request.folder);
      return { session: ++checks === 2 ? "new-session" : "source", checkoutMatches: true, text: "Codex fork verified" };
    },
  };
  assert.equal((await openWorktreeFork(request, context)).ok, true);
  const changed = await openWorktreeFork(request, {
    ...context, open: async () => {},
    status: async () => ({ session: "child", checkoutMatches: false, text: "HEAD differs. Codex fork verified." }),
  });
  assert.equal(changed.ok, false);
  assert.match(changed.text, /HEAD differs.*Codex fork verified/);
  assert.deepEqual(opened, [{ argv: request.argv, folder: request.folder, place: "tab" }]);
  assert.match((await openWorktreeFork(request, { ...context, status: async () => ({}) })).text, /unverified.*new.*\/target/);
  assert.match((await openWorktreeFork(request, { ...context, open: async () => { throw new Error(); } })).text, /confirm.*new.*\/target/);
  assert.match((await openWorktreeFork(request, { ...context, local: () => false })).text, /local space/);
});
