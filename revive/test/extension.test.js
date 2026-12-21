// Durable omp exits with a slow hook, without requiring TypeScript support.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, existsSync, chmodSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { POSIX_HARNESS } from "./helpers/platform.js";
import { defaultSocket } from "../mods/revive/lib/extension.js";

const ENGINE = resolve("mods/revive/revive.mjs");
const ID = "0190f3a2-7c41-7b5e-9d2a-3e6f1c8b4a17";

async function setup(t, { delayStart = 0, delayEnd = 0, writable = true } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "revive-exit-")));
  mkdirSync(join(dir, "lib"));
  copyFileSync("mods/revive/lib/extension.js", join(dir, "lib", "extension.js"));
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  writeFileSync(join(dir, "revive.mjs"), `import { appendFileSync } from "node:fs";
let text = ""; for await (const c of process.stdin) text += c;
const p = JSON.parse(text);
appendFileSync(${JSON.stringify(join(dir, "hook-pid"))}, String(process.pid));
await new Promise(r => setTimeout(r, p.hook_event_name === "SessionStart" ? ${delayStart} : ${delayEnd}));
appendFileSync(${JSON.stringify(join(dir, "events"))}, JSON.stringify(p) + "\\n");
`);
  const helpers = await import(pathToFileURL(join(dir, "lib", "extension.js")));
  const saved = { HC_TERMINAL_ID: process.env.HC_TERMINAL_ID, HC_TERMINAL_SOCKET: process.env.HC_TERMINAL_SOCKET };
  let engine;
  try {
    process.env.HC_TERMINAL_ID = "t1";
    delete process.env.HC_TERMINAL_SOCKET;
    engine = helpers.revive({ agent: "omp", args: ["--agent", "omp"] });
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
  t.after(() => engine.queue);
  const transcript = join(dir, ...(writable ? [] : ["missing"]), "session.jsonl");
  if (writable) writeFileSync(transcript, "{}\n");
  const rec = { agent: "omp", session: ID, transcript };
  const ctx = { cwd: dir, sessionManager: { getSessionId: () => rec.session, getSessionFile: () => rec.transcript } };
  const events = () => existsSync(join(dir, "events")) ? readFileSync(join(dir, "events"), "utf8").trim().split("\n").map(JSON.parse) : [];
  return { dir, engine, rec, ctx, events, closed: (r = rec, terminal = "t1", socket = "") => helpers.exitRecorded(r, terminal, socket) };
}

for (const phase of ["start", "end"]) {
  const name = phase === "start" ? "omp /exit remains durable while a four-second start hook is pending"
    : "omp /exit bypasses label cleanup that would take four seconds";
  test(name, async (t) => {
    const f = await setup(t, { delayStart: phase === "start" ? 4000 : 0, delayEnd: phase === "end" ? 4000 : 0 });
    const start = f.engine.send(f.ctx, { hook_event_name: "SessionStart" });
    if (phase === "end") await start;
    const before = Date.now();
    await f.engine.forget(f.ctx);
    assert.ok(Date.now() - before < 2000, "shutdown must finish before omp's two-second timeout");
    assert.equal(f.closed(), true, "exit is durable without awaiting hc");
    assert.equal(f.closed(f.rec, "t1", defaultSocket()), true, "the dialog's implicit default core matches its explicit socket");
    assert.equal(f.events().some(p => p.hook_event_name === "SessionEnd"), false);
    assert.equal(f.closed({ ...f.rec, session: "other" }), false);
    assert.equal(f.closed(f.rec, "t2"), false, "another terminal's copy stays resumable");
    assert.equal(f.closed(f.rec, "t1", "another-core.sock"), false, "another core stays independent");
    await f.engine.queue;
    assert.deepEqual(f.events().map(p => p.hook_event_name), ["SessionStart"], "no delayed clear can erase a newer session");
    assert.equal(f.closed(), true, "the record remains authoritative over stale labels");
  });
}

test("explicitly resuming an exited omp session makes a later interruption resumable", async (t) => {
  const f = await setup(t);
  await f.engine.send(f.ctx, { hook_event_name: "SessionStart" });
  await f.engine.forget(f.ctx);
  assert.equal(f.closed(), true);
  f.engine.listen();
  const start = f.engine.send(f.ctx, { hook_event_name: "SessionStart", source: "resume" });
  assert.equal(f.closed(), false, "start clears the exit before waiting for hc");
  const ended = f.engine.ended();
  process.emit("SIGHUP", "SIGHUP");
  assert.equal(await ended, true);
  await start;
  assert.equal(f.closed(), false, "a core restart does not write an intentional exit");
});

test("a queued start uses its original session when omp switches before the hook runs", async (t) => {
  const f = await setup(t);
  f.engine.send(f.ctx, { hook_event_name: "SessionStart" });
  f.rec.session = "next-session";
  await f.engine.send(f.ctx, { hook_event_name: "SessionStart" });
  assert.deepEqual(f.events().map(p => p.session_id), [ID, "next-session"]);
});

test("an unavailable exit-record directory falls back to awaiting label cleanup", async (t) => {
  const f = await setup(t, { writable: false, delayEnd: 100 });
  await f.engine.forget(f.ctx);
  assert.equal(f.closed(), false);
  assert.equal(f.events()[0].reason, "prompt_input_exit");
});

test("a restarted shell, the dialog and manual Resume ignore stale omp labels after /exit", POSIX_HARNESS, async (t) => {
  const f = await setup(t, { delayStart: 4000 });
  // The extension's host really exits, then its pending cleanup is killed:
  // no delayed hook can rescue this test by eventually clearing the labels.
  const host = join(f.dir, "host.mjs");
  writeFileSync(host, `
process.env.HC_TERMINAL_ID = "t1"; delete process.env.HC_TERMINAL_SOCKET;
const { revive } = await import("./lib/extension.js");
const engine = revive({ agent: "omp" });
const ctx = { cwd: ${JSON.stringify(f.dir)}, sessionManager: { getSessionId: () => ${JSON.stringify(ID)}, getSessionFile: () => ${JSON.stringify(f.rec.transcript)} } };
engine.send(ctx, { hook_event_name: "SessionStart" });
const { existsSync } = await import("node:fs");
while (!existsSync(${JSON.stringify(join(f.dir, "hook-pid"))})) await new Promise(r => setTimeout(r, 10));
await engine.forget(ctx);
process.exit(0);
`);
  execFileSync(process.execPath, [host]);
  process.kill(Number(readFileSync(join(f.dir, "hook-pid"), "utf8")));
  assert.equal(f.closed(), true);
  assert.equal(f.events().some(p => p.hook_event_name === "SessionEnd"), false);
  const labels = { "revive.agent": "omp", "revive.session": ID, "revive.transcript": f.rec.transcript, "revive.cwd": f.dir, "revive.shell": "1" };
  const hc = join(f.dir, "hc.cjs");
  writeFileSync(hc, `#!/usr/bin/env node
const fs = require("fs"); const [cmd, t] = process.argv.slice(2);
if (cmd === "get") console.log(JSON.stringify({ address: t, state: "live", pid: 4242, labels: ${JSON.stringify(labels)}, foreground: { pid: 4242, argv: ["zsh"] } }));
else if (cmd === "ls") console.log(JSON.stringify({ terminals: [{ address: "t1" }] }));
else fs.appendFileSync(${JSON.stringify(join(f.dir, "calls"))}, cmd + "\\n");
`);
  chmodSync(hc, 0o755);
  const env = { ...process.env, REVIVE_HC: hc, HC_TERMINAL_ID: "t1" };
  delete env.HC_TERMINAL_SOCKET;
  const run = (args, terminal = "t1") => execFileSync(process.execPath, [ENGINE, ...args], { env: { ...env, HC_TERMINAL_ID: terminal }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.equal(run(["check", "--shell", "4242"]), "");
  assert.deepEqual(JSON.parse(run(["list"])).entries, []);
  assert.throws(() => run(["resume", "t1"], "t9"), err => /no remembered session/.test(String(err.stderr)));
  assert.equal(existsSync(join(f.dir, "calls")), false, "no resume command or new resume label is sent");
});
