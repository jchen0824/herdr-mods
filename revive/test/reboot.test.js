// Reboot messages through the engine: `messages`, `broadcast`, and
// the greeting `check` gives a session it resumes after a reboot. A fake `hc`
// serves the terminals from terminals.json and logs what it is asked to send;
// REVIVE_MESSAGES keeps the settings in a temporary folder.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DEFAULTS } from "../mods/revive/lib/messages.js";
import { POSIX_HARNESS } from "./helpers/platform.js";

const ENGINE = resolve("mods/revive/revive.mjs");
const ID = "9e458eb4-72c3-41c2-88bf-2f7f79f3716f";

const base = { ...process.env };
for (const k of ["CLAUDE_CONFIG_DIR", "CODEX_HOME", "HC_TERMINAL_ID", "HC_TERMINAL_SOCKET", "REVIVE_SHELL", "REVIVE_BOOT_MS"]) delete base[k];

function world(terminals = []) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "revive-reboot-")));
  const state = join(root, "terminals.json");
  const sends = join(root, "sends.log");
  const gets = join(root, "gets.log");
  const hc = join(root, "hc");
  writeFileSync(state, JSON.stringify(terminals));
  writeFileSync(hc, `#!/usr/bin/env node
const fs = require("fs");
const [cmd, t, ...rest] = process.argv.slice(2);
const all = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, "utf8"));
const one = all.find((x) => x.address === t);
if (cmd === "ls") console.log(JSON.stringify({ terminals: all.map((x) => ({ address: x.address })) }));
else if (cmd === "get") {
  // \`flipTo\`: what the terminal shows from its second look on (the agent exited meanwhile).
  const seen = fs.existsSync(${JSON.stringify(gets)}) ? fs.readFileSync(${JSON.stringify(gets)}, "utf8").split("\\n").filter((x) => x === t).length : 0;
  fs.appendFileSync(${JSON.stringify(gets)}, t + "\\n");
  if (!one) process.exit(1);
  console.log(JSON.stringify(seen && one.flipTo ? { ...one, ...one.flipTo } : one));
}
else if (cmd === "label") {}
else if (cmd === "send") {
  // Like hc: text that starts with "-" is an unknown option unless "--" comes first.
  const [to, ...words] = process.argv.slice(3);
  const target = all.find((x) => x.address === to);
  const text = words[0] === "--" ? words[1] : words[0];
  if (words[0] !== "--" && text.startsWith("-")) { process.stderr.write("unexpected argument\\n"); process.exit(2); }
  if (target?.blocked) { process.stderr.write(to + " is blocked\\n"); process.exit(1); }
  fs.appendFileSync(${JSON.stringify(sends)}, JSON.stringify({ t: to, text, from: process.env.HC_TERMINAL_ID ?? null }) + "\\n");
}
`);
  chmodSync(hc, 0o755);
  const file = join(root, "state", "messages.json");
  const env = (extra = {}) => ({ ...base, REVIVE_HC: hc, REVIVE_MESSAGES: file, ...extra });
  const run = (args, extra = {}) => spawnSync("node", [ENGINE, ...args], { encoding: "utf8", env: env(extra) });
  const sent = () => (existsSync(sends) ? readFileSync(sends, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  const set = (list) => writeFileSync(state, JSON.stringify(list));
  return { root, run, sent, set, file };
}

const agentTerminal = (address, argv, extra = {}) => ({ address, state: "live", pid: 4242, labels: {}, foreground: { pid: 5000, argv }, ...extra });

test("messages shows the defaults, and set keeps a change", POSIX_HARNESS, () => {
  const w = world();
  const first = JSON.parse(w.run(["messages"]).stdout);
  assert.deepEqual(first, { ...DEFAULTS, postOn: false, defaults: DEFAULTS });
  const r = w.run(["messages", "set", "--pre", "Save it all.", "--post-on", "on"]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { pre: "Save it all.", post: DEFAULTS.post, postOn: true, defaults: DEFAULTS });
  assert.deepEqual(JSON.parse(readFileSync(w.file, "utf8")), { pre: "Save it all.", postOn: true });
  const reset = JSON.parse(w.run(["messages", "set", "--reset", "pre", "--post", ""]).stdout);
  assert.equal(reset.pre, DEFAULTS.pre);
  assert.equal(reset.post, "");
  assert.notEqual(w.run(["messages", "set", "--post-on", "maybe"]).status, 0);
  assert.notEqual(w.run(["messages", "set", "--pre"]).status, 0, "a flag without its value");
  // A message that looks like a flag is still the value of the one before it.
  const odd = JSON.parse(w.run(["messages", "set", "--pre", "--post", "--post", "x"]).stdout);
  assert.equal(odd.pre, "--post");
  assert.equal(odd.post, "x");
});

test("broadcast types the pre-reboot message into every running agent, never as a note, and says which it couldn't", POSIX_HARNESS, () => {
  const w = world([
    agentTerminal("t1", ["claude", "--model", "sonnet", "--resume", ID]),
    agentTerminal("t2", ["/bin/zsh", "-l"]),
    agentTerminal("t3", ["codex"], { blocked: true }),
    agentTerminal("t4", ["codex", "resume", ID]),
    { address: "t5", state: "finished", labels: {}, foreground: { argv: ["claude"] } },
    agentTerminal("t6", ["vim", "claude"]),
    agentTerminal("t7", ["claude", "-p", "summarize"]),
    agentTerminal("m1/t8", ["claude", "--resume", ID]),
    agentTerminal("t10", ["codex", "login"]),
    agentTerminal("t11", ["claude", "mcp", "serve"]),
    agentTerminal("t13", ["claude", "--model", "sonnet", "mcp", "serve"]),
    agentTerminal("t14", ["cursor-agent", "--model", "auto", "mcp", "list"]),
    agentTerminal("t12", ["claude", "--resume", ID], { flipTo: { foreground: { pid: 4242, argv: ["/bin/zsh", "-l"] } } }),
  ]);
  const r = w.run(["broadcast"], { HC_TERMINAL_ID: "t9" });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.sent.map((s) => s.terminal).sort(), ["t1", "t4"]);
  assert.deepEqual(out.failed.map((s) => [s.terminal, s.agent]).sort(), [["t12", "claude"], ["t3", "codex"]]);
  assert.match(out.failed.find((f) => f.terminal === "t3").error, /blocked/);
  assert.match(out.failed.find((f) => f.terminal === "t12").error, /no longer in front/, "the agent exited between the list and the send");
  const sent = w.sent();
  assert.equal(sent.length, 2);
  for (const s of sent) {
    assert.equal(s.text, DEFAULTS.pre);
    assert.equal(s.from, null, "without HC_TERMINAL_ID: typed, not an <hc> note");
  }
  // Not another program naming an agent, not a one-shot run, not another machine's agent,
  // not a login or an MCP server: t6, t7, m1/t8, t10 and t11 are neither sent nor failed.
});

test("broadcast reaches the Claude picker and leaves Copilot login and Droid exec alone", POSIX_HARNESS, () => {
  const w = world([
    agentTerminal("t1", ["claude", "--resume", "--model", "sonnet"]),
    agentTerminal("t2", ["claude", "-r"]),
    agentTerminal("t3", ["copilot", "--model", "gpt-5", "login"]),
    agentTerminal("t4", ["droid", "-m", "gpt-5", "exec", "x"]),
    agentTerminal("t5", ["claude", "--resume", "mcp", "serve"]),
  ]);
  const r = w.run(["broadcast"]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(w.sent().map((s) => s.t).sort(), ["t1", "t2"]);
});

test("broadcast refuses an empty pre-reboot message", POSIX_HARNESS, () => {
  const w = world([agentTerminal("t1", ["claude"])]);
  w.run(["messages", "set", "--pre", "  "]);
  const r = w.run(["broadcast"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /empty/);
  assert.equal(w.sent().length, 0);
});

test("a message that starts with a dash is still sent, not read by hc as an option", POSIX_HARNESS, () => {
  const w = world([agentTerminal("t1", ["pi", "--session", ID])]);
  w.run(["messages", "set", "--pre", "- Save your work."]);
  assert.equal(w.run(["broadcast"]).status, 0);
  assert.deepEqual(w.sent().map((x) => x.text), ["- Save your work."]);
});

test("broadcast --text sends the text the dialog confirmed, not the file's", POSIX_HARNESS, () => {
  const w = world([agentTerminal("t1", ["claude", "--resume", ID])]);
  w.run(["messages", "set", "--pre", "Changed since."]);
  assert.equal(w.run(["broadcast", "--text", "As confirmed."]).status, 0);
  assert.deepEqual(w.sent().map((x) => x.text), ["As confirmed."]);
  assert.notEqual(w.run(["broadcast", "--text"]).status, 0);
  assert.notEqual(w.run(["broadcast", "--text", "  "]).status, 0, "empty");
});

test("check gives a session it resumes after a reboot the post-reboot message, when turned on", POSIX_HARNESS, () => {
  const w = world();
  const work = join(w.root, "work");
  mkdirSync(work);
  const config = join(w.root, "config");
  const project = join(config, "projects", work.replace(/[^A-Za-z0-9]/g, "-"));
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, `${ID}.jsonl`), "{}\n");
  const at = 1_700_000_000_000;
  const labels = { "revive.agent": "claude", "revive.session": ID, "revive.shell": "1", "revive.cwd": work, "revive.at": String(at) };
  const check = (boot) => {
    w.set([{ address: "t1", state: "live", pid: 4242, labels }]);
    return w.run(["check", "--shell", "4242"], { HC_TERMINAL_ID: "t1", CLAUDE_CONFIG_DIR: config, REVIVE_BOOT_MS: String(boot) }).stdout;
  };
  const tail = new RegExp(`claude --resume ${ID}\\n`);
  // Off by default: the resume is as before.
  assert.match(check(at + 1000), tail);
  w.run(["messages", "set", "--post-on", "on", "--post", "Back from the reboot."]);
  const after = check(at + 1000);
  assert.match(after, new RegExp(`claude --resume ${ID} 'Back from the reboot\\.'`));
  assert.match(after, /with the post-reboot message/);
  // The dialog's manual Resume uses the same record and settings, without a first prompt.
  const manual = w.run(["resume", "t1"], { CLAUDE_CONFIG_DIR: config, REVIVE_BOOT_MS: String(at + 1000) });
  assert.equal(manual.status, 0, manual.stderr);
  const reset = "printf '\\033[?1000l\\033[?1002l\\033[?1003l\\033[?1006l\\033[?2031l'; ";
  assert.deepEqual(w.sent().map((s) => s.text), [`${reset}cd -- ${work} && claude --resume ${ID}`]);
  // A core restart: the machine was up before the record.
  const restart = check(at - 1000);
  assert.match(restart, tail);
  assert.doesNotMatch(restart, /post-reboot/);
});

test("check resumes without the message when it can't go on the command line", POSIX_HARNESS, () => {
  const w = world();
  const work = join(w.root, "work");
  mkdirSync(work);
  const config = join(w.root, "config");
  const project = join(config, "projects", work.replace(/[^A-Za-z0-9]/g, "-"));
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, `${ID}.jsonl`), "{}\n");
  const at = 1_700_000_000_000;
  w.set([{ address: "t1", state: "live", pid: 4242, labels: { "revive.agent": "claude", "revive.session": ID, "revive.shell": "1", "revive.cwd": work, "revive.at": String(at) } }]);
  // Starts with "-": it would read as a flag, so this resume goes without it.
  w.run(["messages", "set", "--post-on", "on", "--post", "- Back from the reboot."]);
  const r = w.run(["check", "--shell", "4242"], { HC_TERMINAL_ID: "t1", CLAUDE_CONFIG_DIR: config, REVIVE_BOOT_MS: String(at + 1000) });
  assert.match(r.stdout, new RegExp(`claude --resume ${ID}\\n`));
  assert.doesNotMatch(r.stdout, /post-reboot/);
  assert.deepEqual(w.sent(), [], "nothing is typed in later either");
});
