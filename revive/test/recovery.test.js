import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cameBack, readRecord } from "../mods/revive/lib/core.js";
import { recoveryBatch, runRecovery } from "../mods/revive/lib/runtime.js";
import { POSIX_HARNESS } from "./helpers/platform.js";

const id = "0190f3a2-7c41-7b5e-9d2a-3e6f1c8b4a17";

test("bulk recovery keeps one terminal per conversation and excludes individual-only actions", () => {
  const row = { group: "recoverable", action: "resume", rec: { agent: "codex", session: id } };
  const other = { ...row, rec: { agent: "pi", session: id } };
  const missing = { ...row, group: "missing", action: "forget" };
  const rows = [row, { ...row, rec: { agent: "codex", session: id.toUpperCase() } },
    other, { ...row, action: null }, { ...row, rec: { agent: "omp", session: id }, warning: "Continue" },
    missing, missing];
  assert.deepEqual(recoveryBatch(rows, "recoverable"), [row, other]);
  assert.deepEqual(recoveryBatch(rows, "missing"), [missing, missing]);
});

test("one failed terminal does not stop the batch and a space change stops further sends", async () => {
  const calls = [], results = [];
  const rows = ["t1", "t2", "t3"].map(address => ({ action: "resume", address, key: "v1" }));
  await runRecovery(rows, async args => {
    calls.push(args);
    return calls.length === 1 ? { ok: false, error: "busy" } : { ok: true };
  }, () => calls.length < 2, (row, result) => results.push([row.address, result]));
  assert.deepEqual(calls, [["recovery", "resume", "t1", "v1"], ["recovery", "resume", "t2", "v1"]]);
  assert.deepEqual(results, [["t1", "busy"], ["t2", "Resume sent"], ["t3", "Switch to a local space."]]);
});

function harness(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "revive-recovery-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const store = join(root, "terminals.json");
  const log = join(root, "sends");
  const hc = join(root, "hc");
  writeFileSync(log, "");
  writeFileSync(hc, `#!${process.execPath}
const fs = require("node:fs");
const [cmd, address, ...args] = process.argv.slice(2);
const path = ${JSON.stringify(store)};
const terminals = JSON.parse(fs.readFileSync(path));
const t = terminals.find(t => t.address === address);
if (cmd === "ls") console.log(JSON.stringify({ terminals }));
else if (cmd === "get") console.log(JSON.stringify(t));
else if (cmd === "send") {
  if (process.env.HC_TERMINAL_ID || t.reject) process.exit(1);
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify([address, ...args]) + "\\n");
  // SessionStart may finish before the engine reads the terminal again.
  if (t.start) {
    Object.assign(t.labels, { "revive.foreground": "123:now", "revive.failed": "" }, t.start);
    t.foreground = { pid: 123, argv: [t.labels["revive.agent"]] };
    fs.writeFileSync(path, JSON.stringify(terminals));
  }
} else if (cmd === "label") {
  for (const arg of args) {
    const [name, value] = arg.split("=");
    if (value) t.labels[name] = value;
    else delete t.labels[name];
  }
  fs.writeFileSync(path, JSON.stringify(terminals));
} else process.exit(2);
`, { mode: 0o700 });
  const env = { ...process.env, HOME: root, CODEX_HOME: root, CLAUDE_CONFIG_DIR: root, REVIVE_HC: hc, HC_TERMINAL_ID: "t9" };
  const terminal = (address, labels = {}, extra = {}) => ({
    address, state: "live", pid: process.pid, foreground: { pid: process.pid, argv: ["zsh"] },
    labels: { "revive.agent": "pi", "revive.session": address, "revive.cwd": root, "revive.shell": String(process.pid), ...labels },
    ...extra,
  });
  const cli = (...args) => spawnSync(process.execPath, [resolve("mods/revive/revive.mjs"), "recovery", ...args], { env, encoding: "utf8" });
  const list = () => {
    const r = cli();
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout).entries;
  };
  const write = (...rows) => writeFileSync(store, JSON.stringify(rows));
  const read = () => JSON.parse(readFileSync(store));
  const sent = () => readFileSync(log, "utf8");
  return { cli, root, terminal, list, write, read, sent };
}

test("the dashboard groups local records, explains blockers and excludes unremembered and remote terminals", POSIX_HARNESS, t => {
  const { terminal, list, write, root } = harness(t);
  const foreground = argv => ({ foreground: { pid: process.pid, argv } });
  write(terminal("t1", {}, foreground(["pi"])),
    terminal("t2", { "revive.shell": "1" }),
    terminal("t3", { "revive.failed": "123" }),
    terminal("t4", { "revive.cwd": join(root, "gone") }),
    terminal("t5", { "revive.transcript": join(root, "gone.jsonl") }),
    terminal("t6", {}, foreground(["vim"])),
    terminal("t7", { "revive.session": "t1" }),
    terminal("t8", { "revive.agent": "omp", "revive.restore": "on" }),
    terminal("t9", { "revive.agent": "claude", "revive.needs": '["CLAUDE_CONFIG_DIR"]' }),
    terminal("t10", { "revive.session": "" }), terminal("remote/t1"));
  const rows = list();
  assert.deepEqual(rows.map(r => r.group), ["running", "recoverable", "failed", "missing", "missing", "failed", "failed", "recoverable", "failed"]);
  assert.deepEqual(rows.map(r => r.action), [undefined, "resume", "resume", "forget", "forget", undefined, undefined, "resume", undefined]);
  assert.match(rows[5].reason, /idle shell/);
  assert.match(rows[6].reason, /another terminal/);
  assert.match(rows[7].warning, /Continue/);
  assert.match(rows[8].reason, /CLAUDE_CONFIG_DIR/);
});

test("a different foreground agent leaves the remembered session visible but blocked", POSIX_HARNESS, t => {
  const { terminal, list, write, cli, sent } = harness(t);
  const saved = terminal("t1", { where: "Project / 1" });
  write(saved);
  const [{ key }] = list();
  write({ ...saved, foreground: { pid: process.pid, argv: ["codex"] } },
    terminal("t2", {}, { foreground: { pid: process.pid, argv: ["pi", "--session", id] } }),
    terminal("t3", { "revive.session": id }));
  const rows = list();
  assert.deepEqual(rows.map(r => r.address), ["t1", "t2", "t3"]);
  assert.equal(rows[0].where, "Project / 1");
  for (const row of rows.slice(0, 2)) {
    assert.equal(row.rec.agent, "pi");
    assert.equal(row.rec.session, row.address);
    assert.equal(row.group, "failed");
    assert.match(row.reason, /busy/i);
    assert.equal(row.action, undefined);
  }
  assert.match(rows[2].reason, /another terminal/);
  assert.equal(cli("resume", "t1", key).status, 1);
  assert.equal(sent(), "");
});

test("a fast SessionStart still produces the came-back notice for the resumed session", POSIX_HARNESS, t => {
  const { terminal, list, write, cli } = harness(t);
  write(terminal("t1", { "revive.failed": "100", "revive.resumed": "50" }, { start: {} }));
  const [{ key }] = list();
  const before = Date.now();
  assert.equal(cli("resume", "t1", key).status, 0);
  const back = cameBack(list(), { seen: 50 });
  assert.deepEqual(back.list.map(row => row.address), ["t1"]);
  assert.ok(back.latest >= before);
});

test("a session or agent replacing the record during delivery gets no resume mark", POSIX_HARNESS, t => {
  const { terminal, list, write, cli, read } = harness(t);
  for (const start of [{ "revive.session": "other" }, { "revive.agent": "omp" }]) {
    write(terminal("t1", {}, { start }));
    const [{ key }] = list();
    assert.equal(cli("resume", "t1", key).status, 0);
    assert.equal(readRecord(read()[0].labels).resumed, null);
  }
});

test("a returned Codex rollout cancels cleanup and a permission override requires an individual resume", POSIX_HARNESS, t => {
  const { cli, root, terminal, list, write, read } = harness(t);
  write(terminal("t1", { "revive.agent": "codex", "revive.session": id, "revive.flags": '["--yolo"]' }));
  const [missing] = list();
  assert.equal(missing.action, "forget");
  const dir = join(root, "sessions", "2026", "11", "01");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `rollout-2026-11-01-${id}.jsonl`), "{}");
  assert.equal(cli("forget", "t1", missing.key).status, 1);
  assert.equal(readRecord(read()[0].labels).session, id);
  const [available] = list();
  assert.equal(available.action, "resume");
  assert.match(available.warning, /permission/);
});

test("Forget affects only a confirmed missing record and keeps terminal preferences", POSIX_HARNESS, t => {
  const { cli, root, terminal, list, write, read, sent } = harness(t);
  const row = terminal("t1", { "revive.cwd": join(root, "gone"), "revive.auto": "off" });
  write(row);
  const [{ key }] = list();
  assert.equal(cli("resume", "t1", key).status, 1);
  assert.equal(cli("forget", "remote/t1", key).status, 1);
  write(terminal("t1", { ...row.labels, "revive.session": "replacement" }));
  assert.equal(cli("forget", "t1", key).status, 1);
  assert.equal(readRecord(read()[0].labels).session, "replacement");
  write(row);
  assert.equal(cli("forget", "t1", key).status, 0);
  assert.equal(readRecord(read()[0].labels), null);
  assert.equal(read()[0].labels["revive.auto"], "off");
  assert.equal(sent(), "");
});

test("a failed directory read is not a missing session and cannot enable cleanup", POSIX_HARNESS, t => {
  const { root, terminal, list, write } = harness(t);
  const dir = join(root, "sessions");
  mkdirSync(dir);
  writeFileSync(join(dir, "2026"), "unexpected file in place of directory");
  write(terminal("t1", { "revive.agent": "codex", "revive.session": id }));
  const [row] = list();
  assert.equal(row.group, "failed");
  assert.equal(row.action, undefined);
  assert.match(row.reason, /access/);
});

test("Retry rechecks the foreground and record, preserving failed state on rejected sends", POSIX_HARNESS, t => {
  const { cli, terminal, list, write, read, sent } = harness(t);
  const row = terminal("t2", { "revive.failed": "100" });
  write(row);
  const [{ key }] = list();
  write({ ...row, foreground: { pid: process.pid, argv: ["pi"] } });
  assert.equal(cli("resume", "t2", key).status, 1);
  write(terminal("t2", { ...row.labels, "revive.flags": '["--model","new"]' }));
  assert.equal(cli("resume", "t2", key).status, 1);
  write({ ...row, reject: true });
  assert.equal(cli("resume", "t2", key).status, 1);
  assert.equal(readRecord(read()[0].labels).failed, 100);
  assert.equal(sent(), "");
  write(row);
  assert.equal(cli("resume", "t2", key).status, 0);
  assert.match(sent(), /--session.*t2/);
  assert.equal(readRecord(read()[0].labels).failed, null);
  const [waiting] = list();
  assert.equal(waiting.action, undefined);
  assert.match(waiting.reason, /Waiting/);
  assert.equal(cli("resume", "t2", key).status, 1);
  assert.equal(sent().trim().split("\n").length, 1);
});
