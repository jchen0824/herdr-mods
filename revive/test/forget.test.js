// `revive.mjs forget`: a session its agent's SessionEnd kept (a SIGTERM reports
// "other"), which the tool that sent the signal knows was ended on purpose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:net";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readRecord } from "../mods/revive/lib/core.js";
import { POSIX_HARNESS } from "./helpers/platform.js";

const ENGINE = resolve("mods/revive/revive.mjs");
const ID = "0190f3a2-7c41-7b5e-9d2a-3e6f1c8b4a17";
const OTHER = "0190f3a2-7c41-7b5e-9d2a-3e6f1c8b4a18";

const run = promisify(execFile);

// A core answering on its socket: forget asks whether one is up before any `hc`.
async function setup(t, { session = ID, foreground = { pid: 4242, argv: ["zsh"] }, app = null, nextSession = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "revive-forget-"));
  const core = createServer((c) => c.end());
  const sock = join(dir, "core.sock");
  await new Promise((resolve) => core.listen(sock, resolve));
  t.after(() => { core.close(); rmSync(dir, { recursive: true, force: true }); });
  const labelsPath = join(dir, "labels.json");
  writeFileSync(labelsPath, JSON.stringify({
    "revive.agent": "claude", "revive.session": session, "revive.cwd": dir,
    "revive.shell": "4242", "revive.auto": "off", "revive.restore": "on",
  }));
  const hc = join(dir, "hc.cjs");
  writeFileSync(hc, `#!/usr/bin/env node
const fs = require("fs");
const [cmd, t, ...rest] = process.argv.slice(2);
const path = ${JSON.stringify(labelsPath)};
const labels = JSON.parse(fs.readFileSync(path, "utf8"));
if (cmd === "get") {
  console.log(JSON.stringify({ address: t, state: "live", pid: 4242, labels, foreground: ${JSON.stringify(foreground)}, status: ${JSON.stringify(app ? { app, state: "idle" } : null)} }));
  // Simulate SessionStart writing after the snapshot but before forget's label request.
  const next = ${JSON.stringify(nextSession)};
  if (next) fs.writeFileSync(path, JSON.stringify({ ...labels, "revive.session": next, "revive.flags": '["--model","opus"]' }));
} else if (cmd === "label") {
  for (const arg of rest) {
    const eq = arg.indexOf("=");
    const key = arg.slice(0, eq);
    const value = arg.slice(eq + 1);
    if (value) labels[key] = value;
    else delete labels[key];
  }
  fs.writeFileSync(path, JSON.stringify(labels));
  fs.appendFileSync(${JSON.stringify(join(dir, "labels.log"))}, JSON.stringify([t, ...rest]) + "\\n");
}
`);
  chmodSync(hc, 0o755);
  const env = { ...process.env, REVIVE_HC: hc, HC_TERMINAL_ID: "t1", HC_TERMINAL_SOCKET: sock };
  const forget = (args, extra = {}) => run(process.execPath, [ENGINE, "forget", ...args], { env: { ...env, ...extra } });
  const labelled = () => (existsSync(join(dir, "labels.log")) ? readFileSync(join(dir, "labels.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  const labels = () => JSON.parse(readFileSync(labelsPath, "utf8"));
  return { forget, labelled, labels, sock };
}

test("forget hides this terminal's session and keeps the person's choices", POSIX_HARNESS, async (t) => {
  const f = await setup(t);
  await f.forget(["--session", ID]);
  assert.equal(f.labelled()[0][0], "t1");
  const labels = f.labels();
  assert.equal(readRecord(labels), null);
  assert.equal(labels["revive.auto"], "off");
  assert.equal(labels["revive.restore"], "on");
});

test("forget preserves a session recorded between the read and the write", POSIX_HARNESS, async (t) => {
  const f = await setup(t, { nextSession: OTHER });
  await f.forget(["--session", ID]);
  assert.equal(f.labelled().length, 1);
  const record = readRecord(f.labels());
  assert.equal(record?.session, OTHER);
  assert.equal(record.agent, "claude");
  assert.deepEqual(record.flags, ["--model", "opus"]);
});

test("forget takes another terminal by its address", POSIX_HARNESS, async (t) => {
  const f = await setup(t);
  await f.forget(["t7", "--session", ID]);
  assert.equal(f.labelled()[0][0], "t7");
});

test("forget leaves a session started in the terminal since then", POSIX_HARNESS, async (t) => {
  const f = await setup(t, { session: OTHER });
  await f.forget(["--session", ID]);
  assert.deepEqual(f.labelled(), []);
});

test("forget refuses without a valid session id or a terminal", POSIX_HARNESS, async (t) => {
  const f = await setup(t);
  const usage = (err) => /usage: revive.mjs forget/.test(String(err.stderr));
  await assert.rejects(f.forget([]), usage);
  await assert.rejects(f.forget(["--session", "not an id"]), usage);
  await assert.rejects(f.forget(["--session", ID], { HC_TERMINAL_ID: "" }), usage);
  assert.deepEqual(f.labelled(), []);
});

test("forget does not start a core that is down", POSIX_HARNESS, async (t) => {
  const f = await setup(t);
  const down = join(tmpdir(), `revive-no-core-${process.pid}.sock`);
  await f.forget(["--session", ID], { HC_TERMINAL_SOCKET: down });
  assert.deepEqual(f.labelled(), []);
});

test("forget checks the default core when HC_TERMINAL_SOCKET is unset", POSIX_HARNESS, async (t) => {
  const f = await setup(t);
  await f.forget(["t1", "--session", ID], { HC_TERMINAL_SOCKET: "", REVIVE_HC_SOCKET: join(tmpdir(), `revive-no-core-${process.pid}.sock`) });
  assert.deepEqual(f.labelled(), [], "a default core that is down is left alone");
  await f.forget(["t1", "--session", ID], { HC_TERMINAL_SOCKET: "", REVIVE_HC_SOCKET: f.sock });
  assert.equal(f.labelled().length, 1, "a default core that is up is asked");
});

test("forget leaves the record while an agent runs in the terminal's foreground", POSIX_HARNESS, async (t) => {
  // This test's own process stands in for an agent that is alive.
  const f = await setup(t, { foreground: { pid: process.pid, argv: ["claude"] } });
  await f.forget(["--session", ID]);
  assert.deepEqual(f.labelled(), [], "a live agent may be recording a new session");
});

test("forget hides the record once the agent named in the foreground has exited", POSIX_HARNESS, async (t) => {
  const f = await setup(t, { foreground: { pid: 999999, argv: ["claude"] } });
  await f.forget(["--session", ID]);
  assert.equal(f.labelled().length, 1, "the core may still name an agent that is gone");
});

test("forget hides the record under a live script the terminal's last report still names as the agent", POSIX_HARNESS, async (t) => {
  // A script running forget in the foreground once the agent has exited, its
  // process alive (this test's), and the agent's report not yet replaced.
  const f = await setup(t, { foreground: { pid: process.pid, argv: ["sh", "./end-session.sh"] }, app: "claude" });
  await f.forget(["--session", ID]);
  assert.equal(f.labelled().length, 1, "only the foreground's own command line names a live agent");
});
