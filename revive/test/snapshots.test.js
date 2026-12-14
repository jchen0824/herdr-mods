import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawnSync, execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { command } from "../mods/revive/lib/core.js";
import { claudeProject, sessionDir, agentDirs } from "../mods/revive/lib/sessions.js";
import { nativeSessionNote, openWorktreeFork, restoreSnapshot } from "../mods/revive/lib/runtime.js";
import { snapshotFlags, snapshotFolder } from "../mods/revive/lib/snapshots.js";
import { vetSnapshotFolder, snapshotGitExecutable } from "../mods/revive/revive.mjs";
import { POSIX_HARNESS, WINDOWS } from "./helpers/platform.js";

const engine = resolve("mods/revive/revive.mjs");

function snapshotHarness(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "revive-snapshots-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, "home");
  const state = join(root, "state");
  const inventory = join(root, "inventory.json");
  const hc = join(root, "hc");
  const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_STATE_HOME: state, REVIVE_HC: hc, PATH: root + delimiter + process.env.PATH };
  for (const k of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "HC_TERMINAL_ID", "HC_TERMINAL_SOCKET", "PI_CODING_AGENT_DIR", "PI_CODING_AGENT_SESSION_DIR"]) delete env[k];
  const git = (cwd, ...args) => execFileSync("git", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
  writeFileSync(hc, `#!${process.execPath}
const fs = require("node:fs");
const rows = JSON.parse(fs.readFileSync(${JSON.stringify(inventory)}, "utf8"));
if (process.argv[2] === "ls") console.log(JSON.stringify({ terminals: rows.map(({ address }) => ({ address })) }));
else if (process.argv[2] === "get") console.log(JSON.stringify(rows.find(({ address }) => address === process.argv[3])));
else if (process.argv[2] === "label") {
  const { labels } = rows.find(row => row.address === process.argv[3]);
  for (const arg of process.argv.slice(4)) {
    const i = arg.indexOf("=");
    const key = arg.slice(0, i), value = arg.slice(i + 1);
    if (value) labels[key] = value;
    else delete labels[key];
  }
  fs.writeFileSync(${JSON.stringify(inventory)}, JSON.stringify(rows));
}
else process.exit(2);
`, { mode: 0o700 });
  for (const bin of ["claude", "codex", "pi", "omp"]) writeFileSync(join(root, bin), "#!/bin/sh\nexit 0\n", { mode: 0o700 });
  // The test process stands in for the foreground agent that invokes the hook.
  writeFileSync(join(root, "ps"), `#!/bin/sh
echo '${process.pid} 1 Sat Oct 31 18:49:55 2026 claude'
`, { mode: 0o700 });
  const nodeArgs = [];
  const cli = (...args) => spawnSync(process.execPath, [...nodeArgs, engine, ...args], { encoding: "utf8", env });
  const run = (...args) => {
    const r = cli(...args);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout && JSON.parse(r.stdout);
  };

  return { root, home, state, inventory, env, git, cli, run, nodeArgs };
}

function nativeHarness(t) {
  const harness = snapshotHarness(t);
  const { root, home, state, env, inventory } = harness;
  for (const key of ["HC_SESSION", "HC_SOCKET", "REVIVE_HC_SOCKET"]) delete env[key];
  const cwd = join(root, "repo");
  mkdirSync(cwd);
  const session = "019abcde-1234-7890-8123-123456789abc";
  const store = join(home, ".codex", "sessions", "2026", "01", "01");
  mkdirSync(store, { recursive: true });
  const rollout = join(store, `rollout-test-${session}.jsonl`);
  writeFileSync(rollout, [
    { type: "session_meta", payload: { id: session, cwd } },
    { type: "event_msg", payload: { type: "user_message", message: "private prompt" } },
  ].map(row => JSON.stringify(row)).join("\n") + "\n");
  writeFileSync(join(root, "ps"), `#!/bin/sh
echo '800 1 Sat Oct 31 18:49:55 2020 zsh'
echo '801 800 Sat Oct 31 18:49:56 2020 codex'
`);
  const live = { address: "t1", state: "live", keep: true, created_ms: Date.parse("Sat Oct 31 18:49:55 2020"),
    pid: 800, foreground: { pid: 801, argv: ["codex"], cwd }, labels: {} };
  const publish = () => writeFileSync(inventory, JSON.stringify([live]));
  publish();
  const dir = join(state, "herdr-core", "default");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, "terminals.json");
  const shell = { pid: 800, start: 100 };
  const record = { owner: { pid: 801, start: 101 }, ancestors: [shell], owner_cwd: cwd, reported_cwd: cwd,
    gone_since: null, argv: ["/never/execute/codex", "resume", session] };
  const word = { time: Math.floor(Date.now() / 1000), record };
  const saved = { ...live, resume: { token: "private token", user: String(process.getuid()), root: shell, words: { 801: word } } };
  const save = (row = saved) => writeFileSync(file, JSON.stringify({ terminals: { 239: row } }), { mode: 0o600 });
  save();
  return { ...harness, session, live, cwd, publish, file, rollout, saved, save };
}

test("Core identifies a live daemon session for fork, recovery, snapshots and explicit Remember", POSIX_HARNESS, (t) => {
  const { root, cwd, session, inventory, file, git, run, cli } = nativeHarness(t);
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "--allow-empty", "-qm", "initial");
  writeFileSync(join(root, "codex"), "#!/bin/sh\nprintf 'codex-cli 0.177.3\\n'\n");
  const before = readFileSync(file, "utf8");
  const [entry] = run("list", "--focus", "t1", "--worktree").entries;
  assert.equal(entry.native, true);
  assert.ok(entry.unrecorded && entry.rememberable && entry.forkable);
  assert.deepEqual(command(entry.rec, "fork"), ["codex", "fork", session]);
  assert.equal(entry.worktree.branch, "main");
  const [row] = run("recovery").entries;
  assert.equal(row.group, "running");
  assert.equal(row.action, undefined);
  const snapshot = run("snapshot-save", "Daemon");
  assert.equal(snapshot.entries[0].session, session);
  assert.equal(snapshot.entries[0].reason, null);
  assert.equal(run("snapshot-prepare", snapshot.id, "0").reason, "already-running");
  assert.doesNotMatch(JSON.stringify([entry, row, snapshot]), /private token|private prompt|never\/execute/);
  assert.match(cli("adopt", "t1", "--dry-run").stdout, /Would remember 1/);
  assert.deepEqual(JSON.parse(readFileSync(inventory))[0].labels, {});
  assert.equal(readFileSync(file, "utf8"), before);
  const request = run("worktree-create", "t1", JSON.stringify(entry.worktree), "forked");
  assert.deepEqual(request.argv, [join(root, "codex"), "fork", "--cd", request.folder, "--no-daemon", session]);
  assert.equal(cli("adopt", "t1").status, 0);
  writeFileSync(file, "broken");
  assert.equal(run("list").entries[0].rec.session, session);
  assert.equal(run("list").entries[0].unrecorded, undefined);
});

test("Core sessions use Codex defaults on the card, in snapshots and after Remember", POSIX_HARNESS, (t) => {
  const { session, live, publish, run, cli } = nativeHarness(t);
  live.foreground.argv.push("--yolo", "-m", "other", "--sandbox", "danger-full-access");
  publish();
  const [entry] = run("list", "--focus", "t1").entries;
  assert.ok(entry.native && entry.forkable);
  assert.match(nativeSessionNote(entry), /Fork and resume use Codex defaults.*launch flags.*Choose Remember/);
  assert.deepEqual(entry.rec.flags, []);
  assert.deepEqual(command(entry.rec, "fork"), ["codex", "fork", session]);
  assert.deepEqual(command(entry.rec), ["codex", "resume", session]);
  assert.deepEqual(run("snapshot-save", "Defaults").entries[0].flags, []);
  assert.equal(cli("adopt", "t1").status, 0);
  const [remembered] = run("list").entries;
  assert.equal(remembered.unrecorded, undefined);
  assert.deepEqual(command(remembered.rec), ["codex", "resume", session]);
});

function standaloneHarness(t) {
  const harness = nativeHarness(t);
  const { cwd, home, env, git, run, nodeArgs } = harness;
  git(cwd, "init", "-q", "-b", "main");
  git(cwd, "-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "--allow-empty", "-qm", "initial");
  const releases = join(home, ".codex", "packages", "standalone", "releases");
  const install = version => {
    const dir = join(releases, version + "-aarch64-apple-darwin", "bin");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "codex"), `#!/bin/sh\necho codex-cli ${version}\n`, { mode: 0o700 });
    return dir;
  };
  const sibling = join(install("0.177.3"), "codex");
  const current = install("0.177.4");
  env.PATH = current + delimiter + env.PATH;
  // Intercept only the engine's OS probes before it imports the builtins.
  // Production keeps its absolute lsof and /proc paths.
  nodeArgs.push("--import", new URL("./helpers/standalone-probes.js", import.meta.url).href);
  const preview = () => run("list", "--focus", "t1", "--worktree").entries[0].worktree;
  return { ...harness, preview, sibling };
}

test("a worktree uses the verified standalone sibling only when the OS identifies it for the foreground PID", POSIX_HARNESS, (t) => {
  const { env, preview, sibling, run } = standaloneHarness(t);
  env.TEST_EXE = sibling + ".other";
  assert.match(preview().reason, /verified with Codex 0.177.3/);
  env.TEST_EXE = sibling;
  const approved = preview();
  assert.equal(approved.bin, sibling);
  const request = run("worktree-create", "t1", JSON.stringify(approved), "forked");
  assert.equal(request.argv[0], sibling);
});

test("standalone lookup follows CODEX_HOME without bypassing launch requirements", POSIX_HARNESS, (t) => {
  const { cwd, home, env, preview, sibling, live, publish, session } = standaloneHarness(t);
  // A custom store still blocks native launches that need its environment.
  // An independently recorded hook with no such need can use its sibling.
  const original = join(home, ".codex");
  env.CODEX_HOME = join(home, "custom");
  renameSync(original, env.CODEX_HOME);
  env.PATH = env.PATH.replace(original, env.CODEX_HOME);
  env.TEST_EXE = sibling.replace(original, env.CODEX_HOME);
  assert.match(preview().reason, /launch requirements/);
  live.labels = { "revive.agent": "codex", "revive.session": session, "revive.cwd": cwd, "revive.at": String(Date.now()) };
  publish();
  assert.equal(preview().bin, env.TEST_EXE);
});

test("Core diagnostics give one redacted reason per rejection only with REVIVE_DEBUG", POSIX_HARNESS, (t) => {
  const { env, saved, save, file, cli, rollout } = nativeHarness(t);
  chmodSync(dirname(file), 0o750);
  delete env.REVIVE_DEBUG;
  assert.equal(cli("list").stderr, "");
  env.REVIVE_DEBUG = "1";
  const rejected = reason => {
    const result = cli("list");
    assert.equal(result.status, 0);
    assert.deepEqual(JSON.parse(result.stdout).entries, []);
    assert.equal(result.stderr, `revive: Core lookup: ${reason}\n`);
  };
  rejected("unsafe state directory");
  chmodSync(dirname(file), 0o700);
  for (const [change, reason] of [
    [{ keep: false }, "saved terminal not kept"],
    [{ pid: 999 }, "foreground pid mismatch"],
    [{ foreground: { pid: 801, cwd: "private path" } }, "foreground cwd mismatch"],
  ]) {
    save({ ...saved, ...change });
    rejected(reason);
  }
  const record = saved.resume.words[801].record;
  record.argv.push("private flag");
  save();
  rejected("invalid resume argv");
  record.argv.pop();
  save();
  writeFileSync(rollout, "private prompt");
  rejected("missing or mismatched rollout");
});

test("Core state must be private, current, local and corroborated by the Codex conversation", POSIX_HARNESS, (t) => {
  const { saved, save, file, live, publish, session, rollout, env, run, cli } = nativeHarness(t);
  const absent = () => assert.deepEqual(run("list").entries, []);
  for (const tamper of [
    row => row.created_ms++, row => row.resume.user = "other", row => row.resume.root.start++,
    row => row.resume.words[801].time = 1, (_, rec) => rec.owner.pid++,
    (_, rec) => rec.gone_since = 1, (_, rec) => rec.reported_cwd = dirname(rec.owner_cwd),
    (_, rec) => rec.argv.push("--yolo"), (_, rec) => rec.argv[1] = "fork", (_, rec) => rec.argv[2] = "--last",
  ]) {
    const row = JSON.parse(JSON.stringify(saved));
    tamper(row, row.resume.words[801].record);
    save(row);
    absent();
  }
  writeFileSync(file, "{");
  absent();
  save();
  for (const [key, value] of [["HC_TERMINAL_SOCKET", "/different/core.sock"], ["HC_SOCKET", "/other.sock"],
    ["HC_SESSION", "other"], ["REVIVE_HC_SOCKET", "relative.sock"]]) {
    env[key] = value;
    absent();
    delete env[key];
  }
  env.HC_SESSION = "default";
  env.HC_SOCKET = env.HC_TERMINAL_SOCKET = env.REVIVE_HC_SOCKET = join(dirname(file), "custom.sock");
  assert.equal(run("list").entries[0].native, true);
  chmodSync(file, 0o644);
  absent();
  chmodSync(file, 0o600);
  live.labels["revive.forgotten." + session] = "1";
  publish();
  absent();
  live.labels = {};
  publish();
  const original = readFileSync(rollout, "utf8");
  writeFileSync(rollout, original.replace(live.foreground.cwd, dirname(live.foreground.cwd)));
  absent();
  writeFileSync(rollout, JSON.stringify({ type: "session_meta", payload: { id: session, cwd: live.foreground.cwd } }));
  absent();
  assert.deepEqual(run("recovery").entries, []);
  const invalid = cli("snapshot-save", "Invalid");
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /There are no eligible sessions to save/);
});

test("a stale hook record blocks Remember but leaves the active Core session available", POSIX_HARNESS, (t) => {
  const { live, session, publish, inventory, run, cli } = nativeHarness(t);
  const older = "019abcde-1234-7890-8123-123456789abd";
  live.labels = { "revive.agent": "codex", "revive.session": older, "revive.cwd": live.foreground.cwd,
    "revive.foreground": "799:Sat Oct 31 18:49:55 2020" };
  publish();
  const [entry] = run("list", "--focus", "t1").entries;
  assert.ok(entry.native && entry.unrecorded && entry.forkable);
  assert.equal(entry.rec.session, session);
  assert.equal(entry.rememberable, false);
  assert.match(entry.rememberWhy, /already remembers another session/);
  assert.doesNotMatch(nativeSessionNote(entry), /Choose Remember/);
  assert.match(nativeSessionNote(entry), /Snapshots include the active session/);
  const [running, saved] = run("recovery").entries;
  assert.equal(running.group, "running");
  assert.equal(running.rec.session, session);
  assert.equal(saved.group, "saved");
  assert.equal(saved.rec.session, older);
  assert.ok(saved.reason.includes(session));
  assert.match(saved.reason, /snapshots/);
  assert.equal(saved.action, undefined);
  assert.equal(saved.address, running.address);
  assert.notEqual(saved.key, running.key);
  assert.deepEqual(run("snapshot-save", "Active").entries.map(e => e.session), [session]);
  for (const args of [["--dry-run"], []]) {
    const result = cli("adopt", "t1", ...args);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /already has a remembered session/);
    assert.deepEqual(JSON.parse(readFileSync(inventory))[0].labels, live.labels);
  }
});

test("a current SessionStart takes priority over a different Core record", POSIX_HARNESS, (t) => {
  const { live, publish, inventory, run, cli } = nativeHarness(t);
  const other = "019abcde-1234-7890-8123-123456789abd";
  live.labels = { "revive.agent": "codex", "revive.session": other, "revive.cwd": live.foreground.cwd, "revive.at": String(Date.now()) };
  publish();
  const [entry] = run("list").entries;
  assert.equal(entry.rec.session, other);
  assert.equal(entry.native, undefined);
  assert.equal(entry.rememberable, undefined);
  for (const args of [["--dry-run"], []]) {
    assert.match(cli("adopt", "t1", ...args).stderr, /already has a remembered session/);
    assert.deepEqual(JSON.parse(readFileSync(inventory))[0].labels, live.labels);
  }
  assert.deepEqual(run("recovery").entries.map(row => row.rec.session), [other]);
});

for (const agent of ["pi", "omp"]) {
  test(`a restarted ${agent} session is captured and only blocks its own restore`, POSIX_HARNESS, (t) => {
    const { root, home, inventory, env, run } = snapshotHarness(t);
    const session = "019abcde-1234-7890-8123-123456789abc";
    const other = "019abcde-1234-7890-8123-123456789abd";
    const store = join(home, "." + agent, "agent", "sessions", "--" + root.slice(1).replaceAll("/", "-") + "--");
    mkdirSync(store, { recursive: true });
    for (const id of [session, other]) {
      writeFileSync(join(store, `test_${id}.jsonl`), JSON.stringify({ type: "session", id, cwd: root }) + "\n");
    }
    const terminal = (address, id) => ({
      state: "live", address, cwd: root, pid: process.pid,
      labels: { "revive.agent": agent, "revive.session": id, "revive.cwd": root, "revive.at": "5" },
    });
    // Both agents rename the foreground process, hiding the resume selector.
    const live = { ...terminal("t1", session), foreground: { pid: process.pid, argv: [agent], cwd: root } };
    writeFileSync(inventory, JSON.stringify([live, terminal("t2", other)]));
    execFileSync(process.execPath, [engine, "hook", "--agent", agent], {
      env: { ...env, HC_TERMINAL_ID: "t1" },
      input: JSON.stringify({ hook_event_name: "SessionStart", session_id: session, cwd: root, argv: [agent] }),
    });
    assert.equal(JSON.parse(readFileSync(inventory))[0].labels["revive.at"], "5");
    const saved = run("snapshot-save", "Restarted");
    assert.deepEqual(saved.entries.map(e => e.session), [session, other]);
    assert.equal(run("snapshot-prepare", saved.id, "0").reason, "already-running");
    assert.equal(run("snapshot-prepare", saved.id, "1").argv.at(-1), other);
    // A new occupant with the same PID has not reported a session yet.
    writeFileSync(join(root, "ps"), `#!/bin/sh\necho '${process.pid} 1 Sun Nov 1 12:00:00 2026 ${agent}'\n`);
    assert.equal(run("snapshot-prepare", saved.id, "1").reason, "unknown-live");
  });
}

test("snapshots outlive terminals, store selected metadata, and recheck each session", POSIX_HARNESS, async (t) => {
  const { root, home, state, inventory, env, git, cli, run } = snapshotHarness(t);
  const repo = join(root, "repo");
  const worktree = join(root, "linked");
  const plain = join(root, "plain");
  const detached = join(root, "detached");
  for (const dir of [repo, plain, detached]) mkdirSync(dir);
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "data"), "original");
  git(repo, "add", "data");
  git(repo, "-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-qm", "initial");
  git(repo, "worktree", "add", "-qb", "feature", worktree);
  git(repo, "worktree", "add", "-q", "--detach", detached);
  writeFileSync(join(repo, "data"), "modified");
  const gitState = () => [git(repo, "status", "--porcelain"), git(repo, "worktree", "list", "--porcelain"),
    readFileSync(join(repo, ".git", "index")).toString("hex"), readFileSync(join(repo, "data"), "utf8")];
  const before = gitState();

  const claudeStore = (cwd, id) => {
    const dir = join(home, ".claude", "projects", claudeProject(cwd));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${id}.jsonl`), JSON.stringify({ cwd, sessionId: id, secret: "private-conversation" }) + "\n");
  };
  claudeStore(repo, "38f41934-d1dd-4a21-9b9a-4c1fbcc20560");
  claudeStore(worktree, "210faa8d-1819-4e39-8856-2baa60eff839");
  const rollout = join(home, ".codex", "sessions", "2026", "01", "01");
  mkdirSync(rollout, { recursive: true });
  const codexId = "019abcde-1234-7890-8123-123456789abc";
  writeFileSync(join(rollout, `rollout-2026-01-01T01-00-00-${codexId}.jsonl`),
    JSON.stringify({ type: "session_meta", payload: { id: codexId, cwd: plain } }) + "\n");
  const row = (number, cwd, id, extra = {}) => ({
    state: "live", address: `t${number}`, title: "private-title", pid: process.pid, cwd,
    labels: {
      where: "Workspace / project",
      "revive.agent": "claude", "revive.session": id, "revive.cwd": cwd, ...extra,
    },
  });
  const first = row(1, repo, "38f41934-d1dd-4a21-9b9a-4c1fbcc20560", { "revive.flags": JSON.stringify([
    "--model=opus", "--model=opus-project-privatevalue", "--dangerously-skip-permissions",
    "--api-key", "sk-private-value", "private-command",
  ]) });
  const rows = [first, row(2, worktree, "210faa8d-1819-4e39-8856-2baa60eff839"), row(3, plain, codexId, {
    "revive.agent": "codex", "revive.flags": '["-m","gpt-5.4","--yolo","--sandbox","danger-full-access"]',
  }), row(4, detached, "019abcde-1234-7890-8123-123456789ab1", { "revive.env": '{"CLAUDE_CONFIG_DIR":"private-value"}' }),
  row(5, plain, "019abcde-1234-7890-8123-123456789ab2"), row(6, join(root, "missing"), "019abcde-1234-7890-8123-123456789ab3"),
  row(7, plain, "invalid; payload", { "revive.agent": "private-unknown" })];
  const unrecorded = { ...row(8, repo, "unrecorded"), labels: {}, foreground: { pid: process.pid, argv: ["claude"], cwd: repo } };
  mkdirSync(join(home, ".claude", "sessions"));
  writeFileSync(join(home, ".claude", "sessions", `${process.pid}.json`), '{"sessionId":"unrecorded"}');
  writeFileSync(inventory, JSON.stringify([...rows, unrecorded]));

  assert.equal(run("list").entries.some((entry) => entry.unrecorded), true);
  assert.equal(existsSync(state), false);
  const pidFile = join(home, ".claude", "sessions", `${process.pid}.json`);
  writeFileSync(inventory, JSON.stringify([...rows, { ...unrecorded, labels: first.labels }]));
  assert.ok(run("list").entries.find(e => e.address === "t8").unrecorded);
  const fresh = run("snapshot-save", "Only current sessions");
  assert.equal(fresh.entries.length, rows.length);
  run("snapshot-delete", fresh.id);
  rmSync(pidFile);
  writeFileSync(inventory, JSON.stringify(rows));
  assert.deepEqual(run("snapshot-list"), []);
  assert.equal(readdirSync(join(state, "herdr-revive", "snapshots")).filter(name => name.endsWith(".json")).length, 0);
  writeFileSync(inventory, JSON.stringify(["codex", "claude", "droid", "pi", "omp", "cursor", "copilot", "muse", "agy", "grok"]
    .map((agent, i) => row(i + 1, repo, "private-secret-token", { "revive.agent": agent }))));
  const invalid = run("snapshot-save", "Invalid session IDs");
  assert.ok(invalid.entries.every(e => !e.session && e.reason === "invalid-session"));
  assert.doesNotMatch(JSON.stringify(run("snapshot-show", invalid.id)), /private-secret-token/);
  assert.doesNotMatch(readFileSync(join(state, "herdr-revive", "snapshots", invalid.id + ".json"), "utf8"), /private-secret-token/);
  run("snapshot-delete", invalid.id);
  writeFileSync(inventory, JSON.stringify(rows));
  const relativeState = (cwd, ...args) => JSON.parse(execFileSync(process.execPath, [engine, ...args], {
    cwd, env: { ...env, XDG_STATE_HOME: "relative-state" },
  }));
  const local = relativeState(repo, "snapshot-save", "Across folders");
  assert.equal(relativeState(plain, "snapshot-list")[0].id, local.id);
  assert.equal(existsSync(join(repo, "relative-state")), false);
  assert.equal(existsSync(join(home, ".local", "state", "herdr-revive", "snapshots", local.id + ".json")), true);
  const dirs = agentDirs(env);
  const stores = [
    ["droid", join(sessionDir("droid", dirs, repo), codexId + ".jsonl")],
    ["cursor", join(sessionDir("cursor", dirs, repo), codexId, "store.db")],
    ["copilot", join(dirs.copilot, "session-state", codexId, "events.jsonl")],
  ];
  for (const [, path] of stores) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "");
  }
  const piFolder = join(home, ".pi", "agent", "sessions", "--" + repo.slice(1).replaceAll("/", "-") + "--");
  mkdirSync(piFolder, { recursive: true });
  writeFileSync(join(piFolder, "test_" + codexId + ".jsonl"), JSON.stringify({type: "session", id: codexId, cwd: repo}) + "\n");
  writeFileSync(inventory, JSON.stringify([...stores.map(([agent], i) =>
    row(i + 1, repo, codexId, { "revive.agent": agent })), row(4, repo, codexId, { "revive.agent": "pi" })]));
  const evidence = run("snapshot-save", "Check local stores");
  writeFileSync(inventory, "[]");
  for (const i of [0, 1, 2]) assert.equal(run("snapshot-prepare", evidence.id, String(i)).reason, "missing-session");
  assert.equal(evidence.entries[3].reason, null);
  writeFileSync(inventory, JSON.stringify([{ ...unrecorded, foreground: { pid: process.pid, argv: ["pi"], cwd: plain } }]));
  assert.equal(run("snapshot-prepare", evidence.id, "3").reason, "unknown-live");
  run("snapshot-delete", evidence.id);
  writeFileSync(inventory, JSON.stringify(rows));
  const snapshot = run("snapshot-save", "Before restart");
  const { id, created } = snapshot;
  assert.deepEqual(run("snapshot-list"), [{ id, name: snapshot.name, created, count: 7 }]);
  assert.deepEqual(run("snapshot-show", id), snapshot);
  assert.deepEqual(snapshot.entries[0].git, { ref: "main", worktree: repo });
  assert.deepEqual(snapshot.entries[1].git, { ref: "feature", worktree });
  assert.equal(snapshot.entries[2].git, null);
  assert.match(snapshot.entries[3].git.ref, /^Detached HEAD \([0-9a-f]+\)$/);
  assert.equal(snapshot.entries[0].workspace, "Workspace / project");

  const dir = join(state, "herdr-revive", "snapshots");
  const file = join(dir, `${id}.json`);
  chmodSync(state, 0o777);
  assert.notEqual(cli("snapshot-list").status, 0);
  assert.notEqual(cli("snapshot-save", "Unsafe").status, 0);
  assert.notEqual(cli("snapshot-delete", id).status, 0);
  chmodSync(state, 0o700);
  const raw = readFileSync(file, "utf8");
  assert.doesNotMatch(raw, /private-|dangerously|yolo|danger-full-access|CLAUDE_CONFIG_DIR|unrecorded/);

  writeFileSync(inventory, "[]");
  const prepare = (index) => run("snapshot-prepare", id, String(index));
  assert.deepEqual(prepare(0), { argv: ["claude", "--model", "opus", "--resume", "38f41934-d1dd-4a21-9b9a-4c1fbcc20560"], folder: repo, place: "tab" });
  assert.deepEqual(prepare(1), { argv: ["claude", "--resume", "210faa8d-1819-4e39-8856-2baa60eff839"], folder: worktree, place: "tab" });
  assert.deepEqual(prepare(2), { argv: ["codex", "resume", "--model", "gpt-5.4", codexId], folder: plain, place: "tab" });
  assert.deepEqual([3, 4, 5, 6].map((i) => prepare(i).reason), ["extra-environment", "missing-session", "unsafe-folder", "invalid-session"]);
  writeFileSync(inventory, JSON.stringify([{ ...first, address: "t9", foreground: { pid: process.pid, argv: ["claude"] } }]));
  assert.equal(prepare(1).reason, "unknown-live", "an old label cannot identify the current occupant");
  const currentLabels = { ...first.labels, "revive.at": String(Date.now()) };
  writeFileSync(inventory, JSON.stringify([{ ...first, labels: currentLabels, foreground: { pid: process.pid, argv: ["claude"] } }]));
  assert.equal(prepare(0).reason, "already-running");
  writeFileSync(inventory, JSON.stringify([{ ...first, labels: currentLabels, foreground: { pid: process.pid, argv: ["claude", "--resume", "release-review"] } }]));
  assert.equal(prepare(0).reason, "already-running");
  writeFileSync(inventory, JSON.stringify([{ ...first, foreground: { pid: process.pid, argv: ["claude", "--resume", "210faa8d-1819-4e39-8856-2baa60eff839"] } }]));
  assert.equal(prepare(0).folder, repo);
  assert.equal(prepare(1).reason, "already-running");
  writeFileSync(pidFile, JSON.stringify({ sessionId: first.labels["revive.session"] }));
  assert.equal(prepare(0).reason, "already-running", "current PID record supersedes startup UUID");
  assert.equal(prepare(1).folder, worktree);
  rmSync(pidFile);
  const transcript = join(home, ".claude", "projects", claudeProject(repo), first.labels["revive.session"] + ".jsonl");
  writeFileSync(inventory, "[]");
  for (const line of ["", JSON.stringify({ cwd: worktree, sessionId: first.labels["revive.session"] }),
    JSON.stringify({ cwd: repo, sessionId: "different" })]) {
    writeFileSync(transcript, line + "\n");
    assert.equal(prepare(0).reason, "missing-session");
  }
  claudeStore(repo, first.labels["revive.session"]);
  const fork = { ...first, labels: currentLabels, foreground: { pid: process.pid, argv: ["claude", "--resume", "210faa8d-1819-4e39-8856-2baa60eff839", "--fork-session"] } };
  writeFileSync(inventory, JSON.stringify([fork]));
  assert.equal(prepare(0).reason, "already-running");
  assert.equal(prepare(1).folder, worktree);
  writeFileSync(join(home, ".claude", "sessions", `${process.pid}.json`), '{"sessionId":"38f41934-d1dd-4a21-9b9a-4c1fbcc20560"}');
  writeFileSync(inventory, JSON.stringify([{ ...fork, labels: rows[1].labels }]));
  assert.equal(prepare(0).reason, "already-running");
  assert.equal(prepare(1).folder, worktree);
  const codex = (args, labels = { ...rows[2].labels, "revive.at": String(Date.now()) }) => ({
    ...rows[2], labels, foreground: { pid: process.pid, argv: ["codex", ...args] },
  });
  writeFileSync(inventory, JSON.stringify([codex(["resume", "--last", "--model", "gpt-5.4"])]));
  assert.equal(prepare(2).reason, "already-running");
  writeFileSync(inventory, JSON.stringify([codex(["-m", "gpt-5.4", "resume", codexId, "--model=gpt-5.4", "prompt"], {})]));
  assert.equal(prepare(2).reason, "already-running");
  writeFileSync(inventory, JSON.stringify([codex(["resume", "release-review", "--model", "gpt-5.4"])]));
  assert.equal(prepare(2).reason, "already-running");
  writeFileSync(inventory, JSON.stringify([codex(["resume", "019abcde-1234-7890-8123-123456789abd", "--model", "gpt-5.4"], rows[2].labels)]));
  assert.equal(prepare(2).folder, plain);
  writeFileSync(inventory, JSON.stringify([first, codex(["resume", "019abcde-1234-7890-8123-123456789abd"], rows[2].labels)]));
  const reused = run("snapshot-save", "Reused terminal");
  assert.deepEqual(reused.entries.map(entry => entry.agent), ["claude"]);
  run("snapshot-delete", reused.id);
  const stale = codex(["resume", "--last"], {
    ...rows[2].labels, "revive.session": "019abcde-1234-7890-8123-123456789abd", "revive.at": "1",
  });
  writeFileSync(inventory, JSON.stringify([first, stale]));
  assert.equal(prepare(2).reason, "unknown-live");
  delete stale.labels["revive.at"];
  writeFileSync(inventory, JSON.stringify([first, stale]));
  assert.equal(prepare(2).reason, "unknown-live");
  const ambiguous = run("snapshot-save", "Unidentified foreground");
  assert.deepEqual(ambiguous.entries.map(e => e.agent), ["claude"]);
  run("snapshot-delete", ambiguous.id);
  const identified = { ...codex(["resume", codexId], {}), address: "t91" };
  for (const order of [[stale, identified], [identified, stale]]) {
    writeFileSync(inventory, JSON.stringify(order));
    assert.equal(prepare(2).reason, "already-running");
  }
  writeFileSync(inventory, JSON.stringify([{ ...codex(["resume", "--all"], {}), cwd: worktree }]));
  assert.equal(prepare(2).reason, "unknown-live");
  // A whole session can start and exit without any Restore in between.
  writeFileSync(inventory, "[]");
  const reserve = () => run("snapshot-prepare", id, "0", "--reserve");
  const lost = reserve();
  const stalePath = join(dir, readdirSync(dir).find(name => name.startsWith(".opening-")));
  assert.deepEqual(reserve(), { reason: "pending" });
  const reusedOwner = `${process.pid}.1.${lost.token}`;
  mkdirSync(stalePath + ".lock");
  writeFileSync(join(stalePath + ".lock", reusedOwner), "");
  writeFileSync(stalePath, reusedOwner);
  assert.equal(reserve().pending, lost.token, "PID reuse cannot strand the lock or preparing ticket");
  writeFileSync(stalePath, "ready:1." + lost.token);
  assert.equal(reserve().pending, lost.token, "a lost dialog can be cleared without restarting the host");
  run("snapshot-release", "claude", first.labels["revive.session"], lost.token);
  const ticket = reserve().token;
  assert.ok(ticket);
  assert.equal(reserve().reason, "pending");
  const live = { ...first, labels: {}, foreground: { pid: process.pid, argv: ["claude", "--resume", "38f41934-d1dd-4a21-9b9a-4c1fbcc20560"] } };
  writeFileSync(inventory, JSON.stringify([live]));
  const hook = (event) => execFileSync(process.execPath, [engine, "hook", "--agent", "claude"], {
    env: { ...env, HC_TERMINAL_ID: "t1" },
    input: JSON.stringify({ hook_event_name: event, session_id: "38f41934-d1dd-4a21-9b9a-4c1fbcc20560", cwd: repo, reason: "prompt_input_exit" }),
  });
  const submit = () => run("snapshot-can-submit", id, "0", ticket);
  assert.equal(submit().reason, "already-running");
  writeFileSync(inventory, "[]");
  chmodSync(repo, 0o777);
  assert.equal(submit().reason, "unsafe-folder");
  chmodSync(repo, 0o755);
  assert.equal(submit().folder, repo);
  writeFileSync(inventory, JSON.stringify([live]));
  hook("SessionStart");
  assert.equal(submit().reason, "superseded");
  writeFileSync(inventory, JSON.stringify([{ ...live, labels: first.labels }]));
  hook("SessionEnd");
  writeFileSync(inventory, "[]");
  const next = reserve().token;
  assert.ok(next && next !== ticket);
  const release = (agent, session, token) => run("snapshot-release", agent, session, token);
  release("claude", "38f41934-d1dd-4a21-9b9a-4c1fbcc20560", ticket);
  assert.equal(reserve().reason, "pending");
  const ticketFile = join(dir, readdirSync(dir).find((name) => name.startsWith(".opening-")));
  const expired = new Date(Date.now() - 301_000);
  utimesSync(ticketFile, expired, expired);
  assert.deepEqual(reserve(), { reason: "pending" }, "a second dialog cannot clear an in-flight request");
  assert.equal(run("snapshot-ack", "claude", first.labels["revive.session"], next).status, "acknowledged");
  utimesSync(ticketFile, expired, expired);
  const uppercase = first.labels["revive.session"].toUpperCase();
  writeFileSync(inventory, JSON.stringify([row(9, repo, uppercase), row(10, plain, codexId.toUpperCase(), { "revive.agent": "codex" })]));
  const otherCase = run("snapshot-save", "Same session");
  writeFileSync(inventory, "[]");
  assert.equal(run("snapshot-prepare", otherCase.id, "0", "--reserve").pending, next);
  assert.equal(run("snapshot-prepare", otherCase.id, "0").argv.at(-1), first.labels["revive.session"]);
  assert.equal(run("snapshot-prepare", otherCase.id, "1").argv.at(-1), codexId);
  run("snapshot-delete", otherCase.id);
  assert.equal(reserve().pending, next, "an accepted request with no live terminal does not time out");
  // Interrupt the engine after publication of the lock, before the ticket update.
  const interrupted = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      rename(from, to);
      if (to.endsWith(".lock")) process.kill(process.pid, "SIGKILL");
    };
    syncBuiltinESMExports();
    const { reserveOpen } = await import("./mods/revive/lib/snapshots.js");
    reserveOpen("claude", "38f41934-d1dd-4a21-9b9a-4c1fbcc20560");
  `], { env, encoding: "utf8" });
  assert.equal(interrupted.signal, "SIGKILL", interrupted.stderr);
  assert.equal(existsSync(ticketFile + ".lock"), true);
  assert.equal(readFileSync(ticketFile, "utf8"), next);
  assert.equal(release("claude", uppercase, next).status, "released");
  const runAsync = promisify(execFile);
  const retries = await Promise.all(Array.from({ length: 8 }, async () => {
    const { stdout } = await runAsync(process.execPath, [engine, "snapshot-prepare", id, "0", "--reserve"], { env });
    return JSON.parse(stdout);
  }));
  const winners = retries.filter((result) => result.token);
  assert.equal(winners.length, 1);
  assert.equal(retries.filter((result) => result.reason === "pending").length, 7);
  assert.notEqual(winners[0].token, next);
  assert.equal(existsSync(ticketFile + ".lock"), false);
  release("claude", "38f41934-d1dd-4a21-9b9a-4c1fbcc20560", next);
  assert.equal(reserve().reason, "pending");
  release("claude", "38f41934-d1dd-4a21-9b9a-4c1fbcc20560", winners[0].token);
  writeFileSync(inventory, JSON.stringify([{ ...first, address: "ta", labels: {}, foreground: { pid: process.pid, argv: ["claude", "--resume", "38f41934-d1dd-4a21-9b9a-4c1fbcc20560"] } }]));
  assert.equal(prepare(0).reason, "already-running");
  writeFileSync(inventory, JSON.stringify(rows));
  const second = run("snapshot-save", "Other");
  writeFileSync(inventory, JSON.stringify(["--no-extensions", "-ne"].map((flag, i) => row(i+1, repo, codexId, {
    "revive.agent": "pi", "revive.flags": JSON.stringify([flag]),
  }))));
  const disabled = run("snapshot-save", "Extension disabled");
  assert.deepEqual(disabled.entries.map(e => e.reason), ["extension-disabled", "extension-disabled"]);
  run("snapshot-delete", disabled.id);
  writeFileSync(inventory, JSON.stringify(rows));
  const deleted = run("snapshot-save", "Delete during open");
  writeFileSync(inventory, "[]");

  const outcomes = [];
  await restoreSnapshot({ ...deleted, entries: deleted.entries.slice(0, 1) }, {
    prepare: (snapshotId, index) => run("snapshot-prepare", snapshotId, String(index), "--reserve"),
    release,
    canSubmit: (id, i, token) => run("snapshot-can-submit", id, String(i), token),
    open: () => {
      run("snapshot-delete", deleted.id);
      throw new Error("Host rejected the request");
    },
    local: () => true,
    onResult: (_index, result) => outcomes.push(result),
  });
  assert.deepEqual(outcomes, ["open-failed"]);
  const retried = run("snapshot-prepare", second.id, "0", "--reserve");
  assert.ok(retried.token, JSON.stringify(retried));
  release(retried.agent, retried.session, retried.token);

  const moved = join(root, "moved");
  const { status } = spawnSync("mv", [plain, moved]);
  assert.equal(status, 0);
  symlinkSync(moved, plain);
  assert.equal(prepare(2).reason, "unsafe-folder");
  chmodSync(repo, 0o777);
  assert.equal(prepare(0).reason, "unsafe-folder");
  chmodSync(repo, 0o755);
  assert.deepEqual(gitState(), before);

  for (const change of [
    { cwd: worktree }, { agent: "sh" }, { session: "--help" },
    { flags: ["--dangerously-skip-permissions"], argv: ["sh", "-c", "private-command"] },
  ]) {
    const edited = JSON.parse(raw);
    Object.assign(edited.snapshot.entries[0], change);
    writeFileSync(file, JSON.stringify(edited));
    const r = cli("snapshot-prepare", id, "0");
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /missing, damaged, or has been edited/);
    assert.doesNotMatch(r.stderr + r.stdout, /private-command|dangerously/);
  }
  assert.deepEqual(run("snapshot-list").map((item) => [item.id, Boolean(item.invalid)]),
    [[second.id, false], [id, true]]);
  assert.notEqual(cli("snapshot-delete", "../outside").status, 0);
  run("snapshot-delete", id);
  assert.equal(run("snapshot-show", second.id).id, second.id);
  assert.equal(existsSync(file), false);
  assert.equal(existsSync(rollout), true);
});

test("the snapshot allowlist drops privileged options, paths, secrets and unknown models", () => {
  assert.deepEqual(snapshotFlags("copilot", [
    "--model", "sk-private-value", "--allow-all", "--agent", "arbitrary-agent",
    "--reasoning-effort", "high", "--mode", "autopilot",
  ]), ["--reasoning-effort", "high"]);
  assert.deepEqual(snapshotFlags("pi", ["--no-extensions", "--approve", "--thinking", "low", "--model", "../model"]),
    ["--no-extensions", "--thinking", "low"]);
  assert.deepEqual(snapshotFlags("claude", ["--model=opus-project-privatevalue"]), []);
  assert.deepEqual(snapshotFlags("codex", ["-m", "opus"]), []);
  assert.deepEqual(snapshotFlags("claude", ["--model", "opus"]), ["--model", "opus"]);
  assert.deepEqual(snapshotFlags("codex", ["-m", "gpt-5.4"]), ["--model", "gpt-5.4"]);
});

test("snapshot storage rejects a shared Windows state directory", { skip: !WINDOWS }, (t) => {
  // The runner's TEMP can be shared. Start with a private tree under the user profile.
  const state = realpathSync(mkdtempSync(join(homedir(), "revive-shared-state-")));
  t.after(() => rmSync(state, { recursive: true, force: true }));
  // Git for Windows also ships a whoami.exe with different arguments.
  const system = join(process.env.SystemRoot, "System32");
  const icacls = join(system, "icacls.exe");
  const user = execFileSync(join(system, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8" });
  const sid = user.match(/S-1-[\d-]+/)[0];
  execFileSync(icacls, [state, "/inheritance:r", "/grant:r", `*${sid}:(OI)(CI)F`]);
  const dir = join(state, "herdr-revive", "snapshots");
  mkdirSync(dir, { recursive: true });
  const list = () => spawnSync(process.execPath, [engine, "snapshot-list"],
    { encoding: "utf8", env: { ...process.env, XDG_STATE_HOME: state, REVIVE_DEBUG: "1" } });
  const before = list();
  assert.equal(before.status, 0, before.stderr);
  assert.deepEqual(JSON.parse(before.stdout), []);
  // The snapshot directory itself keeps its original ACL.
  execFileSync(icacls, [state, "/grant", "*S-1-1-0:M"]);
  const r = list();
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /depth 2 failed \(ancestor rights /);
  assert.match(r.stderr, /snapshot directory is not private/i);
});

test("dialog restore sends separate argv and folder, reports each result and shares pending opens", async () => {
  const entries = ["one", "one", "bad", "two", "three", "busy"].map((session) => ({ session, agent: "claude" }));
  const snapshot = { id: "snapshot", entries };
  const calls = [], outcomes = [];
  const pending = new Set();
  let local = true;
  const options = {
    local: () => local,
    prepare: async (_id, i) => {
      if (i === 2 || i === 5) return { reason: i === 2 ? "missing-session" : "already-running" };
      if (pending.has(i)) return { reason: "pending" };
      pending.add(i);
      return { token: String(i), ...entries[i], argv: ["stale"], folder: "/stale" };
    },
    canSubmit: (_id, i) => ({ argv: ["claude", "--resume", entries[i].session], folder: `/project ${i}`, place: "tab" }),
    acknowledge: () => {},
    release: (_agent, _session, token) => pending.delete(Number(token)),
    open: async (request) => {
      calls.push(request);
      if (request.argv.at(-1) === "two") throw new Error("private host error");
    },
    onResult: (_index, result) => outcomes.push(result),
  };
  await restoreSnapshot(snapshot, options);
  assert.deepEqual(outcomes, ["requested", "duplicate", "missing-session", "open-failed", "requested", "already-running"]);
  assert.deepEqual(calls, [0, 3, 4].map((i) => ({
    argv: ["claude", "--resume", entries[i].session], folder: `/project ${i}`, place: "tab",
  })));
  outcomes.length = 0;
  await restoreSnapshot(snapshot, options);
  assert.deepEqual(outcomes, ["pending", "duplicate", "missing-session", "open-failed", "pending", "already-running"]);
  local = false;
  outcomes.length = 0;
  await restoreSnapshot(snapshot, options);
  assert.deepEqual(outcomes, entries.map(() => "remote-space"));
});

test("Windows snapshot metadata never looks up git.exe in the project or on PATH", () => {
  assert.equal(snapshotGitExecutable(true, { ProgramFiles: "C:\\Program Files", PATH: ".;C:\\repo" }),
    "C:\\Program Files\\Git\\cmd\\git.exe");
  assert.equal(snapshotGitExecutable(true, { ProgramFiles: ".", PATH: "." }), null);
  assert.equal(snapshotGitExecutable(true, {}), null);
});

test("snapshot launch uses local absolute paths and Windows folder ownership checks", (t) => {
  assert.equal(snapshotFolder("C:\\Projects\\Example", true), true);
  for (const cwd of ["C:relative", "\\drive-relative", "\\\\server\\share", "\\\\?\\C:\\device", "C:\\named:stream"]) {
    assert.equal(snapshotFolder(cwd, true), false, cwd);
  }
  assert.equal(snapshotFolder("relative", false), false);
  assert.equal(snapshotFolder("/project with spaces", false), true);
  if (WINDOWS) {
    const cwd = realpathSync(mkdtempSync(join(tmpdir(), "revive-snapshot-win-")));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const owners = (owned) => () => new Map([[cwd, owned]]);
    assert.equal(vetSnapshotFolder(cwd, { canonical: true, owners: owners(true) }), cwd);
    assert.equal(vetSnapshotFolder(cwd, { canonical: true, owners: owners(false) }), null);
    assert.equal(vetSnapshotFolder(cwd, { canonical: true, owners: owners(null) }), null);
  }
});

test("two dialogs cannot open the same session before the recording hook runs", async () => {
  let calls = 0, finish, start;
  const opened = new Promise((resolve) => { finish = resolve; });
  const opening = new Promise((resolve) => { start = resolve; });
  const results = [];
  const snapshot = { id: "snapshot", entries: [{ agent: "claude", session: "one" }] };
  const options = {
    local: () => true,
    prepare: async () => calls ? { reason: "pending" }
      : { token: "private", argv: ["claude", "--resume", "one"], folder: "/project", place: "tab" },
    canSubmit: () => ({ argv: ["claude", "--resume", "one"], folder: "/project", place: "tab" }),
    acknowledge: () => {},
    open: (request) => { assert.equal(request.token, undefined); calls++; start(); return opened; },
    onResult: (_i, result) => results.push(result),
  };
  const first = restoreSnapshot(snapshot, options);
  await opening;
  await restoreSnapshot(snapshot, options);
  finish();
  await first;
  await restoreSnapshot(snapshot, options);
  assert.equal(calls, 1);
  assert.deepEqual(results, ["pending", "requested", "pending"]);
});

test("the dialog canonicalizes UUIDs and reports a ticket release failure", async () => {
  const session = "38f41934-d1dd-4a21-9b9a-4c1fbcc20560";
  const entries = [session, session.toUpperCase()].map(id => ({ agent: "claude", session: id }));
  const outcomes = [];
  const options = {
    local: () => true,
    prepare: async () => ({ token: "secret", agent: "claude", session, argv: ["claude", "--resume", session] }),
    canSubmit: () => ({ argv: ["claude", "--resume", session], folder: "/project", place: "tab" }),
    acknowledge: () => {},
    open: () => {},
    release: () => { throw new Error("private details"); },
    onResult: (_, result) => outcomes.push(result),
  };
  await restoreSnapshot({ entries: entries.slice(0, 1) }, {
    ...options, prepare: async () => ({ launchBy: 1 }), open: () => assert.fail("stale handoff"),
  });
  assert.equal(outcomes.pop(), "expired");
  await restoreSnapshot({ entries: entries.slice(0, 1) }, {
    ...options, canSubmit: () => ({ reason: "superseded" }), open: () => assert.fail("ticket released by a concurrent hook"), release: () => {},
  });
  assert.equal(outcomes.pop(), "superseded");
  let released = false;
  await restoreSnapshot({ entries: entries.slice(0, 1) }, {
    ...options, canSubmit: () => { throw new Error("changed"); }, open: () => assert.fail("stale snapshot"),
    release: () => { released = true; },
  });
  assert.equal(released, true);
  assert.equal(outcomes.pop(), "check-failed");
  await restoreSnapshot({ entries }, options);
  await restoreSnapshot({ entries: entries.slice(0, 1) }, { ...options, open: () => { throw new Error(); } });
  assert.deepEqual(outcomes, ["requested", "duplicate", "release-failed"]);
});

test("worktree fork revalidates the live source and keeps its new identity in snapshots and recovery", POSIX_HARNESS, async (t) => {
  const { root, home, inventory, git, cli, run } = snapshotHarness(t);
  const source = join(root, "worktree source");
  mkdirSync(source);
  git(source, "init", "-q", "-b", "main");
  git(source, "-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "--allow-empty", "-qm", "initial");
  const sourceId = "019abcde-1234-7890-8123-123456789abc";
  const forkId = "019abcde-1234-7890-8123-123456789abd";
  const store = join(home, ".codex", "sessions", "2026", "10", "31");
  mkdirSync(store, { recursive: true });
  const rollout = (id, cwd, parent = null) => writeFileSync(join(store, `rollout-test-${id}.jsonl`), [
    { type: "session_meta", payload: { id, cwd, forked_from_id: parent, timestamp: new Date("Sat Oct 31 18:49:55 2026").toISOString() } },
    { type: "event_msg", payload: { type: "user_message", message: "keep conversation" } },
  ].map(row => JSON.stringify(row)).join("\n") + "\n");
  const terminal = (address, session, cwd, argv, agent = "codex") => ({
    state: "live", address, cwd, pid: process.pid,
    foreground: { pid: process.pid, argv, cwd },
    labels: { "revive.agent": agent, "revive.session": session, "revive.cwd": cwd, "revive.at": String(Date.now()) },
  });
  const original = terminal("t1", sourceId, source, ["codex"]);
  const inventoryOf = (...rows) => writeFileSync(inventory, JSON.stringify(rows));
  inventoryOf(original);
  writeFileSync(join(root, "codex"), "#!/bin/sh\nprintf 'codex-cli 0.177.3\\n'\n", { mode: 0o700 });
  const preview = () => run("list", "--focus", "t1", "--worktree").entries[0].worktree;
  assert.match(preview().reason, /No recorded Codex conversation/);
  inventoryOf(terminal("t1", sourceId, source, ["claude"], "claude"));
  assert.match(preview().reason, /disabled for Claude Code/);
  inventoryOf(original);
  rollout(sourceId, source);
  if (process.getuid() !== 0) {
    // Keep the journal writable while denying the sibling reservation.
    mkdirSync(join(root, "state"), { recursive: true, mode: 0o700 });
    const denied = preview();
    chmodSync(root, 0o500);
    try {
      const failed = run("worktree-create", "t1", JSON.stringify(denied), "forked");
      assert.equal(failed.pending.stage, "reservation-failed");
      assert.match(failed.pending.text, /Couldn't reserve/);
    } finally {
      chmodSync(root, 0o700);
    }
    assert.equal(existsSync(denied.reservation), false);
    assert.equal(git(source, "branch", "--list", "forked"), "");
    const { review: failure, ...retry } = preview();
    assert.equal(failure.stage, "reservation-failed");
    assert.ok(retry.id && retry.id !== denied.id);
    assert.equal(run("worktree-create", "t1", JSON.stringify(denied), "forked").pending.stage, "reservation-failed");
  }
  const { review: previous, ...approved } = preview();
  assert.equal(approved.branch, "main");
  assert.equal(existsSync(approved.target), false);
  assert.equal(run("list", "--focus", "t1").entries[0].worktree, undefined);
  const create = (state) => cli("worktree-create", "t1", JSON.stringify(state), "forked");
  rollout(forkId, source);
  inventoryOf(terminal("t1", forkId, source, ["codex"]));
  assert.match(create(approved).stderr, /source session changed/i);
  inventoryOf({ ...original, state: "dead" });
  assert.match(create(approved).stderr, /no longer active/);
  assert.equal(existsSync(approved.target), false);
  inventoryOf(original);
  assert.match(cli("worktree-create", "t1", JSON.stringify(approved), "--force").stderr, /valid Git branch name/);
  assert.equal(existsSync(approved.target), false);
  const request = run("worktree-create", "t1", JSON.stringify(approved), "forked");
  assert.deepEqual(request.argv, [join(root, "codex"), "fork", "--cd", request.folder, "--no-daemon", sourceId]);
  assert.equal(run("worktree-status", "t1", approved.id).session, undefined);
  rollout(forkId, request.folder, sourceId);
  const fork = terminal("t2", forkId, request.folder, request.argv);
  inventoryOf(original, { ...fork, labels: {} });
  git(request.folder, "-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "--allow-empty", "-qm", "advance fork");
  const initial = await openWorktreeFork(request, {
    local: () => true, open: async () => {}, wait: async () => {}, report: () => {},
    status: async () => run("worktree-status", "t1", approved.id),
  });
  assert.equal(initial.ok, false);
  assert.match(initial.text, /branch or HEAD differs.*Codex fork verified/);
  const reopened = preview();
  assert.equal(reopened.review.stage, "completed");
  assert.equal(reopened.review.child, forkId);
  assert.match(reopened.review.text, /branch or HEAD differs.*Codex fork verified/);
  inventoryOf(original, fork);
  assert.equal(run("worktree-status", "t1", approved.id).session, forkId);
  const { review, ...secondPreview } = reopened;
  const second = run("worktree-create", "t1", JSON.stringify(secondPreview), "second-fork");
  assert.notEqual(second.target, request.target);
  assert.equal(second.argv.at(-1), sourceId);
  const secondChild = "019abcde-1234-7890-8123-123456789abe";
  // The dialog closed before the first poll and the child has since exited.
  // Neither the first fork in another folder nor an unrelated parent counts.
  inventoryOf(original);
  rollout(secondChild, second.folder, forkId);
  assert.equal(preview().review.stage, "launch-attempted");
  rollout(secondChild, second.folder, sourceId);
  const afterExit = preview();
  assert.equal(afterExit.review.stage, "completed");
  assert.equal(afterExit.review.child, secondChild);
  assert.ok(afterExit.id && afterExit.id !== secondPreview.id);
  const retry = run("worktree-create", "t1", JSON.stringify(secondPreview), "second-fork");
  assert.equal(retry.pending.child, secondChild);
  assert.equal(retry.argv, undefined);
  const secondStatus = run("worktree-status", "t1", secondPreview.id);
  assert.equal(secondStatus.session, secondChild);
  assert.equal(secondStatus.checkoutMatches, true);
  assert.match(secondStatus.text, /approved checkout is registered.*Codex fork verified/);
  // Replaying the first request still returns its durable outcome when its
  // child is gone and a newer request has occupied the source terminal.
  const replay = run("worktree-create", "t1", JSON.stringify(approved), "forked");
  assert.equal(replay.pending.preview.id, approved.id);
  assert.equal(replay.pending.child, forkId);
  assert.equal(replay.argv, undefined);
  assert.equal(preview().review.child, secondChild);
  const { review: completed, ...thirdPreview } = afterExit;
  const third = run("worktree-create", "t1", JSON.stringify(thirdPreview), "third-fork");
  assert.notEqual(third.target, second.target);
  assert.equal(third.argv.at(-1), sourceId);
  inventoryOf(terminal("t1", forkId, request.folder, ["codex"]));
  assert.equal(preview().review, undefined);
  assert.ok(preview().id);
  inventoryOf(original, fork);
  const snapshot = run("snapshot-save", "Fork and source");
  assert.deepEqual(snapshot.entries.map(({ session, cwd }) => [session, cwd]), [[sourceId, source], [forkId, request.folder]]);
  assert.equal(run("snapshot-prepare", snapshot.id, "1").reason, "already-running");
  const recovery = run("recovery");
  assert.deepEqual(recovery.entries.map(row => [row.rec.session, row.address, row.group]), [
    [sourceId, "t1", "running"], [forkId, "t2", "running"],
  ]);
  inventoryOf(original);
  const restored = run("snapshot-prepare", snapshot.id, "1");
  assert.equal(restored.folder, request.folder);
  assert.equal(restored.argv.at(-1), forkId);
});
