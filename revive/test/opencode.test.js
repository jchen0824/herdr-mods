<<<<<<< ours
// OpenCode (herdr-mods): its agent entry, its TUI plugin against fake OpenCode APIs, and its
// install into a throwaway home.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { agentKey, command, carriedFlags, endAction, isOneShot, canFork } from "../mods/revive/lib/core.js";
import { track } from "../mods/revive/opencode/revive.js";
import plugin from "../mods/revive/opencode/revive.js";
import { POSIX_HARNESS } from "./helpers/platform.js";

const ENGINE = resolve("mods/revive/revive.mjs");
const ID = "ses_1f9c2fa9f001X5XWVm5w5PYsWT";

test("OpenCode is known by its command line and its report", () => {
  assert.equal(agentKey(null, ["opencode"]), "opencode");
  assert.equal(agentKey(null, ["/Users/me/.opencode/bin/opencode", "--auto"]), "opencode");
  assert.equal(agentKey("opencode"), "opencode");
  assert.equal(agentKey(null, ["node", "/usr/local/lib/node_modules/opencode-ai/bin/opencode"]), "opencode");
  assert.equal(agentKey(null, ["vim", "opencode"]), null);
});

test("OpenCode resumes with --session, keeps only safe flags, and has no fork", () => {
  const argv = ["opencode", "--auto", "--standalone", "--server", "http://evil", "--session", "ses_old", "--prompt", "hi", "~/proj"];
  const flags = carriedFlags("opencode", argv);
  assert.deepEqual(flags, ["--auto", "--standalone"]);
  const rec = { agent: "opencode", session: ID, flags };
  assert.deepEqual(command(rec), ["opencode", "--auto", "--standalone", "--session", ID]);
  assert.deepEqual(command(rec, "resume", { unattended: true }), ["opencode", "--standalone", "--session", ID], "an automatic resume drops --auto");
  assert.equal(command(rec, "fork"), null);
  assert.equal(canFork("opencode"), false);
});

test("OpenCode's exit is settled; anything else keeps the session", () => {
  assert.equal(endAction("opencode", "exit"), "settle");
  assert.equal(endAction("opencode", "other"), "keep");
  assert.equal(endAction("opencode", null), "keep");
});

test("OpenCode subcommands are one-shot runs; a folder argument isn't", () => {
  assert.ok(isOneShot("opencode", ["opencode", "run", "fix it"]));
  assert.ok(isOneShot("opencode", ["opencode", "serve"]));
  assert.ok(!isOneShot("opencode", ["opencode"]));
  assert.ok(!isOneShot("opencode", ["opencode", "./my-app"]));
});

/** A fake TUI: the route's session, the sessions it knows, and the hooks sent. */
function fakeTui() {
  const state = { route: null, sessions: new Map(), sent: [] };
  const stop = track({
    route: () => state.route,
    get: (id) => state.sessions.get(id),
    cwd: () => "/fallback",
    send: (payload, opts) => state.sent.push([payload, opts]),
    every: 60_000,
  });
  return { state, stop };
}

test("a session whose family isn't known yet is not recorded, and nothing ends", () => {
  const sent = [];
  const sessions = new Map([["ses_child", { id: "ses_child", parentID: "ses_root" }]]);
  const stop = track({ route: () => "ses_child", get: (id) => sessions.get(id), send: (p) => sent.push(p), every: 60_000 });
  stop();
  assert.deepEqual(sent, []);
});

test("start, a switch, and the end reach the engine as Claude-shaped hooks", () => {
  const state = { route: null, sessions: new Map(), sent: [] };
  let tick;
  const realSetInterval = globalThis.setInterval;
  globalThis.setInterval = (fn) => { tick = fn; return realSetInterval(() => {}, 1 << 30); };
  let stop;
  try {
    stop = track({ route: () => state.route, get: (id) => state.sessions.get(id), cwd: () => "/fallback", send: (p) => state.sent.push([p]) });
  } finally { globalThis.setInterval = realSetInterval; }

  state.sessions.set("ses_root", { id: "ses_root", directory: "/w/app" });
  state.sessions.set("ses_child", { id: "ses_child", parentID: "ses_root" });
  state.route = "ses_child";
  tick();
  tick();
  state.sessions.set("ses_other", { id: "ses_other" });
  state.route = "ses_other";
  tick();
  state.route = null; // the home screen: the last session stays on record
  tick();
  stop();

  assert.deepEqual(state.sent.map(([p]) => [p.hook_event_name, p.session_id, p.cwd, p.reason ?? null]), [
    ["SessionStart", "ses_root", "/w/app", null],
    ["SessionStart", "ses_other", "/fallback", null],
    ["SessionEnd", "ses_other", "/fallback", "exit"],
  ]);
});

test("each hook finishes before the next starts, even when the engine is slow", async () => {
  // The plugin and a fake engine in a mod folder of their own: the first start takes longest.
  const mod = mkdtempSync(join(tmpdir(), "revive-opencode-mod-"));
  mkdirSync(join(mod, "opencode"));
  copyFileSync("mods/revive/opencode/revive.js", join(mod, "opencode", "revive.js"));
  const log = join(mod, "log");
  writeFileSync(join(mod, "revive.mjs"), `import fs from "node:fs";
let text = ""; for await (const c of process.stdin) text += c;
const p = JSON.parse(text);
if (p.session_id === "ses_a") await new Promise((r) => setTimeout(r, 400));
fs.appendFileSync(${JSON.stringify(log)}, p.hook_event_name + " " + p.session_id + "\\n");
`);
  const { track: realTrack } = await import(pathToFileURL(join(mod, "opencode", "revive.js")));
  const sessions = new Map([["ses_a", { id: "ses_a" }], ["ses_b", { id: "ses_b" }]]);
  let route = "ses_a";
  let tick;
  const realSetInterval = globalThis.setInterval;
  globalThis.setInterval = (fn) => { tick = fn; return realSetInterval(() => {}, 1 << 30); };
  let stop;
  try { stop = realTrack({ route: () => route, get: (id) => sessions.get(id) }); }
  finally { globalThis.setInterval = realSetInterval; }
  route = "ses_b";
  tick();
  stop();
  assert.equal(readFileSync(log, "utf8"), "SessionStart ses_a\nSessionStart ses_b\nSessionEnd ses_b\n");
});

test("the plugin does nothing outside a herdr terminal", () => {
  const saved = process.env.HC_TERMINAL_ID;
  delete process.env.HC_TERMINAL_ID;
  try {
    let asked = false;
    const api = { ui: { router: { current: () => { asked = true; return null; } } }, data: { session: { get: () => null } } };
    assert.equal(plugin.setup(api), undefined);
    assert.equal(asked, false);
    assert.equal(plugin.id, "herdr-revive");
    assert.equal(typeof plugin.tui, "function");
  } finally { if (saved !== undefined) process.env.HC_TERMINAL_ID = saved; }
});

/** A home with OpenCode's config folder and a fake `opencode` on PATH. */
function home({ cli, tui } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "revive-opencode-"));
  const config = join(dir, ".config", "opencode");
  mkdirSync(config, { recursive: true });
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin", "opencode"), "#!/bin/sh\n");
  chmodSync(join(dir, "bin", "opencode"), 0o755);
  if (cli !== undefined) writeFileSync(join(config, "cli.json"), cli);
  if (tui !== undefined) writeFileSync(join(config, "tui.jsonc"), tui);
  const hc = join(dir, "bin", "hc");
  writeFileSync(hc, `#!/bin/sh\ncase "$1" in ls) echo '{"terminals":[]}' ;; *) exit 1 ;; esac\n`);
  chmodSync(hc, 0o755);
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, SHELL: "/bin/bash", REVIVE_HC: hc, PATH: `${join(dir, "bin")}:${process.env.PATH}` };
  for (const k of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "ZDOTDIR", "XDG_CONFIG_HOME", "OPENCODE_CONFIG_DIR", "HC_TERMINAL_SOCKET", "PI_CODING_AGENT_DIR"]) delete env[k];
  const json = (name) => JSON.parse(readFileSync(join(config, name), "utf8"));
  return {
    config,
    json,
    run: (...args) => execFileSync("node", [ENGINE, ...args], { encoding: "utf8", env }),
    spawn: (...args) => spawnSync("node", [ENGINE, ...args], { encoding: "utf8", env }),
  };
}

test("install adds the plugin folder beside Herdr's, and uninstall takes out only Revive's", POSIX_HARNESS, () => {
  const h = home({ cli: '{ "plugins": ["./herdr-opencode"] }\n', tui: '{ "plugin": ["./herdr-tui-session.js"] }\n' });
  assert.equal(JSON.parse(h.run("doctor")).opencode, false);
  assert.match(h.run("install", "--no-shell"), /herdr-revive[\s\S]*OpenCode loads the plugin the next time it starts/);
  const stub = readFileSync(join(h.config, "herdr-revive", "tui.js"), "utf8");
  assert.match(stub, /herdr-revive: opencode plugin/);
  assert.ok(stub.includes(pathToFileURL(resolve("mods/revive/opencode/revive.js")).href));
  assert.deepEqual(h.json("cli.json").plugins, ["./herdr-opencode", "./herdr-revive"]);
  assert.deepEqual(h.json("tui.jsonc").plugin, ["./herdr-tui-session.js", "./herdr-revive/tui.js"]);
  assert.equal(JSON.parse(h.run("doctor")).opencode, true);
  assert.match(h.run("install", "--no-shell"), /Nothing to change/);
  h.run("uninstall", "--no-shell");
  assert.ok(!existsSync(join(h.config, "herdr-revive")));
  assert.deepEqual(h.json("cli.json").plugins, ["./herdr-opencode"]);
  assert.deepEqual(h.json("tui.jsonc").plugin, ["./herdr-tui-session.js"]);
});

test("install makes cli.json when there is none, leaves a tui.jsonc with comments alone, and skips --no-opencode", POSIX_HARNESS, () => {
  const withComments = '// mine\n{ "plugin": [] }\n';
  const h = home({ tui: withComments });
  h.run("install", "--no-shell", "--no-opencode");
  assert.ok(!existsSync(join(h.config, "herdr-revive")));
  h.run("install", "--no-shell");
  assert.deepEqual(h.json("cli.json"), { plugins: ["./herdr-revive"] });
  assert.equal(readFileSync(join(h.config, "tui.jsonc"), "utf8"), withComments);
});

test("a herdr-revive folder of someone else's is left alone", POSIX_HARNESS, () => {
  const h = home();
  mkdirSync(join(h.config, "herdr-revive"));
  writeFileSync(join(h.config, "herdr-revive", "tui.js"), "export default {};\n");
  const r = h.spawn("install", "--no-shell");
  assert.equal(r.status, 0);
  assert.match(r.stderr, /not Revive's OpenCode plugin/);
  assert.equal(readFileSync(join(h.config, "herdr-revive", "tui.js"), "utf8"), "export default {};\n");
  assert.ok(!existsSync(join(h.config, "cli.json")) || !readFileSync(join(h.config, "cli.json"), "utf8").includes("herdr-revive"));
  // Its registrations are its own too: uninstall leaves them.
  writeFileSync(join(h.config, "cli.json"), '{ "plugins": ["./herdr-revive"] }\n');
  writeFileSync(join(h.config, "tui.jsonc"), '{ "plugin": ["./herdr-revive/tui.js"] }\n');
  h.run("uninstall", "--no-shell");
  assert.deepEqual(h.json("cli.json").plugins, ["./herdr-revive"]);
  assert.deepEqual(h.json("tui.jsonc").plugin, ["./herdr-revive/tui.js"]);
  assert.equal(readFileSync(join(h.config, "herdr-revive", "tui.js"), "utf8"), "export default {};\n");
=======
// OpenCode's TUI plugin against a fake V2 TUI API and a fake engine that logs
// what it is sent. OpenCode has no hook files: the plugin runs in the local TUI
// process and follows the selected root session.

import { test } from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const ID = "ses_d77f5f535ffefGFtR0SCfZQgVN";
const CHILD = "ses_child0000000000000000000";
const OTHER = "ses_other0000000000000000000";
let copies = 0;

/** The plugin and a fake engine in a mod folder of its own, loaded into a fake V2 TUI API. */
async function load(t, { terminal = "t1", delayStart = 0, delayEnd = 0 } = {}) {
  const mod = mkdtempSync(join(tmpdir(), "revive-opencode-"));
  mkdirSync(join(mod, "opencode"));
  writeFileSync(join(mod, "package.json"), '{ "type": "module" }\n');
  writeFileSync(join(mod, "revive.mjs"), `import fs from "node:fs";
let text = ""; for await (const c of process.stdin) text += c;
const payload = JSON.parse(text);
if (payload.hook_event_name === "SessionStart") await new Promise(r => setTimeout(r, ${delayStart}));
if (payload.hook_event_name === "SessionEnd") await new Promise(r => setTimeout(r, ${delayEnd}));
fs.appendFileSync(${JSON.stringify(join(mod, "log"))}, JSON.stringify([process.argv.slice(2), payload]) + "\\n");
`);
  const file = join(mod, "opencode", `tui-${copies++}.js`);
  copyFileSync("mods/revive/opencode/tui.js", file);
  const plugin = (await import(pathToFileURL(file))).default;
  const state = {
    route: null,
    sessions: new Map(),
    listeners: new Set(),
  };
  const api = {
    ui: { router: { current: () => state.route } },
    data: {
      session: { get: (id) => state.sessions.get(id) },
      listen: (fn) => { state.listeners.add(fn); return () => state.listeners.delete(fn); },
    },
  };
  const saved = process.env.HC_TERMINAL_ID;
  process.env.HC_TERMINAL_ID = terminal;
  let cleanup;
  try {
    cleanup = plugin.setup(api);
  } finally {
    if (saved === undefined) delete process.env.HC_TERMINAL_ID; else process.env.HC_TERMINAL_ID = saved;
  }
  const log = () => (existsSync(join(mod, "log"))
    ? readFileSync(join(mod, "log"), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : []);
  const waitFor = async (predicate, timeout = 2000) => {
    const until = Date.now() + timeout;
    while (!predicate()) {
      if (Date.now() > until) throw new Error("timed out waiting for the plugin");
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  const emit = (event) => {
    for (const listener of [...state.listeners]) listener({ details: event });
  };
  const close = async () => { if (cleanup) await cleanup(); };
  t.after(close);
  return { plugin, api, state, log, waitFor, emit, close, mod };
}

test("OpenCode's TUI plugin exports a plain V2 plugin", async () => {
  const mod = mkdtempSync(join(tmpdir(), "revive-opencode-id-"));
  mkdirSync(join(mod, "opencode"));
  writeFileSync(join(mod, "package.json"), '{ "type": "module" }\n');
  const file = join(mod, "opencode", "tui.js");
  copyFileSync("mods/revive/opencode/tui.js", file);
  const source = readFileSync(file, "utf8");
  assert.match(source.split("\n")[0], /herdr-revive: OpenCode TUI plugin/);
  const plugin = (await import(pathToFileURL(file))).default;
  assert.equal(plugin.id, "herdr.opencode.revive");
  assert.equal(typeof plugin.setup, "function");
});

test("records the selected root session and its folder, not a child session", async (t) => {
  const oc = await load(t);
  oc.state.sessions.set(ID, { id: ID, directory: "/w" });
  oc.state.sessions.set(CHILD, { id: CHILD, directory: "/w/sub", parentID: ID });
  oc.state.route = { type: "session", sessionID: CHILD };
  await oc.waitFor(() => oc.log().length === 1);
  const [[args, start]] = oc.log();
  assert.deepEqual(args, ["hook", "--agent", "opencode"]);
  assert.equal(start.hook_event_name, "SessionStart");
  assert.equal(start.session_id, ID);
  assert.equal(start.cwd, "/w");
  assert.equal(start.argv[0], "opencode");

  // Selecting another child of the same root keeps the same record.
  oc.state.route = { type: "session", sessionID: ID };
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(oc.log().length, 1, "same root, no new hook");

  // Switching to another root records the new root in its own folder.
  oc.state.sessions.set(OTHER, { id: OTHER, directory: "/other" });
  oc.state.route = { type: "session", sessionID: OTHER };
  await oc.waitFor(() => oc.log().length === 2);
  assert.equal(oc.log()[1][1].hook_event_name, "SessionStart");
  assert.equal(oc.log()[1][1].session_id, OTHER);
  assert.equal(oc.log()[1][1].cwd, "/other");

  await oc.close();
  await oc.waitFor(() => oc.log().length === 3);
  const end = oc.log()[2][1];
  assert.equal(end.hook_event_name, "SessionEnd");
  assert.equal(end.reason, "prompt_input_exit");
  assert.equal(end.session_id, OTHER);
  assert.equal(end.cwd, "/other");
});

test("updates the recorded directory when it arrives after creation", async (t) => {
  const oc = await load(t);
  oc.state.route = { type: "session", sessionID: ID };
  oc.emit({ type: "session.created", data: { sessionID: ID } });
  oc.emit({ type: "session.updated", data: { info: { id: ID, directory: "/project" } } });
  await oc.close();
  assert.equal(oc.log().at(-2)[1].cwd, "/project");
});

test("leaving the session route forgets the active session", async (t) => {
  const oc = await load(t);
  oc.state.sessions.set(ID, { id: ID, directory: "/w" });
  oc.state.route = { type: "session", sessionID: ID };
  await oc.waitFor(() => oc.log().length === 1);
  oc.state.route = { type: "home" };
  await oc.waitFor(() => oc.log().length === 2);
  const end = oc.log()[1][1];
  assert.equal(end.hook_event_name, "SessionEnd");
  assert.equal(end.reason, "prompt_input_exit");
  assert.equal(end.session_id, ID);
  // Going back records it again.
  oc.state.route = { type: "session", sessionID: ID };
  await oc.waitFor(() => oc.log().length === 3);
  assert.equal(oc.log()[2][1].hook_event_name, "SessionStart");
  assert.equal(oc.log()[2][1].session_id, ID);
});

test("follows session events and forgets a deleted active session", async (t) => {
  const oc = await load(t);
  // A child arrives before its parent is cached: nothing is recorded yet.
  oc.state.sessions.set(CHILD, { id: CHILD, directory: "/w/sub", parentID: ID });
  oc.state.route = { type: "session", sessionID: CHILD };
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(oc.log(), [], "unknown root is ignored for now");
  // The parent arrives in an event; the local cache resolves the root.
  oc.emit({ type: "session.updated", data: { info: { id: ID, directory: "/w" } } });
  oc.state.sessions.set(ID, { id: ID, directory: "/w" });
  await oc.waitFor(() => oc.log().length === 1);
  assert.equal(oc.log()[0][1].session_id, ID);
  // Deleting the active root ends its record.
  oc.state.sessions.delete(ID);
  oc.emit({ type: "session.deleted", data: { sessionID: ID } });
  await oc.waitFor(() => oc.log().length === 2);
  assert.equal(oc.log()[1][1].hook_event_name, "SessionEnd");
  assert.equal(oc.log()[1][1].session_id, ID);
});

test("an unknown session route sends nothing", async (t) => {
  const oc = await load(t);
  oc.state.route = { type: "session", sessionID: ID };
  await new Promise((r) => setTimeout(r, 150));
  assert.deepEqual(oc.log(), []);
  await oc.close();
  assert.deepEqual(oc.log(), []);
});

test("a clean exit queues SessionEnd behind a pending SessionStart", async (t) => {
  const oc = await load(t, { delayStart: 100 });
  oc.state.sessions.set(ID, { id: ID, directory: "/w" });
  oc.emit({ type: "session.updated", data: { info: { id: ID, directory: "/w" } } });
  oc.state.route = { type: "session", sessionID: ID };
  oc.emit({ type: "session.updated", data: { info: { id: ID, directory: "/w" } } });
  await oc.close();
  await oc.waitFor(() => oc.log().length === 2);
  assert.deepEqual(oc.log().map(([, p]) => p.hook_event_name), ["SessionStart", "SessionEnd"]);
});

test("the plugin preserves default signal termination", { skip: process.platform === "win32" }, () => {
  for (const signal of ["SIGTERM", "SIGHUP"]) {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", `
      import plugin from "./mods/revive/opencode/tui.js";
      plugin.setup({});
      setTimeout(() => process.exit(1), 500);
      process.kill(process.pid, "${signal}");
    `], { env: { ...process.env, HC_TERMINAL_ID: "t1" } });
    assert.equal(result.signal, signal, result.stderr.toString());
  }
});

test("ended by a signal keeps the session", async (t) => {
  for (const signal of ["SIGTERM", "SIGHUP"]) {
    const oc = await load(t);
    oc.state.sessions.set(ID, { id: ID, directory: "/w" });
    oc.state.route = { type: "session", sessionID: ID };
    await oc.waitFor(() => oc.log().length === 1);
    process.once(signal, () => {});
    process.emit(signal, signal);
    await oc.close();
    assert.deepEqual(oc.log().map(([, p]) => p.hook_event_name), ["SessionStart"], signal);
  }
});

test("outside a Herdr terminal sends nothing", async (t) => {
  const oc = await load(t, { terminal: "" });
  oc.state.sessions.set(ID, { id: ID, directory: "/w" });
  oc.state.route = { type: "session", sessionID: ID };
  await new Promise((r) => setTimeout(r, 150));
  await oc.close();
  assert.deepEqual(oc.log(), []);
>>>>>>> theirs
});
