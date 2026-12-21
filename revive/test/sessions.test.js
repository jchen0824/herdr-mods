// Finding a running agent's session from the files it writes, for a session
// started before Revive's hooks were installed. Fake stores in a temp home.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, renameSync, symlinkSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentDirs, claudeProject, claudeStartFolder, codexConversation, findSession, savedCodexFork, sessionDir } from "../mods/revive/lib/sessions.js";
import { POSIX_HARNESS } from "./helpers/platform.js";
import { codexPrompt } from "../mods/revive/lib/core.js";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const CWD = "/Users/me/code/my.app";
const T0 = Date.parse("2026-10-31T10:00:00Z");
const at = (path, ms) => utimesSync(path, ms / 1000, ms / 1000);

const home = () => mkdtempSync(join(tmpdir(), "revive-sessions-"));

test("store folders follow HOME and the agents' own variables", () => {
  const dirs = agentDirs({ HOME: "/h" });
  assert.equal(dirs.claude, join("/h", ".claude"));
  assert.equal(dirs.factory, join("/h", ".factory"));
  assert.equal(dirs.cursor, join("/h", ".cursor"));
  assert.equal(agentDirs({ HOME: "/h", CLAUDE_CONFIG_DIR: "/c" }).claude, "/c");
});

test("each agent's per-folder store is named after the folder", () => {
  const dirs = agentDirs({ HOME: "/h" });
  assert.equal(sessionDir("droid", dirs, CWD), join("/h", ".factory", "sessions", "-Users-me-code-my-app"));
  assert.equal(sessionDir("cursor", dirs, CWD), join("/h", ".cursor", "chats", createHash("md5").update(CWD).digest("hex")));
  assert.equal(sessionDir("codex", dirs, CWD), null);
});

test("Claude Code's session is read from its pid file", () => {
  const h = home();
  mkdirSync(join(h, ".claude", "sessions"), { recursive: true });
  writeFileSync(join(h, ".claude", "sessions", "4242.json"), JSON.stringify({ sessionId: A }));
  const dirs = agentDirs({ HOME: h });
  assert.equal(findSession("claude", { dirs, pid: 4242 }), A);
  assert.equal(findSession("claude", { dirs, pid: 1 }), null);
});

test("Copilot CLI's session is the one its process holds a lock in", () => {
  const h = home();
  for (const [id, pid] of [[A, 4242], [B, 77]]) {
    mkdirSync(join(h, ".copilot", "session-state", id), { recursive: true });
    writeFileSync(join(h, ".copilot", "session-state", id, `inuse.${pid}.lock`), "");
  }
  const dirs = agentDirs({ HOME: h });
  assert.equal(findSession("copilot", { dirs, pid: 4242 }), A);
  assert.equal(findSession("copilot", { dirs, pid: 1 }), null);
  assert.equal(agentDirs({ HOME: h, COPILOT_HOME: "/c" }).copilot, "/c");
});

test("droid: the newest session file for the folder written since the agent started", () => {
  const h = home();
  const dirs = agentDirs({ HOME: h });
  const dir = sessionDir("droid", dirs, CWD);
  mkdirSync(dir, { recursive: true });
  for (const [id, ms] of [[A, T0 - 60_000], [B, T0 + 5_000], [C, T0 + 9_000]]) {
    writeFileSync(join(dir, `${id}.jsonl`), "{}\n");
    at(join(dir, `${id}.jsonl`), ms);
  }
  // Not sessions: another kind of file, a bad name.
  writeFileSync(join(dir, `${C}.settings.json`), "{}");
  at(join(dir, `${C}.settings.json`), T0 + 99_000);
  writeFileSync(join(dir, "bad id.jsonl"), "{}");
  at(join(dir, "bad id.jsonl"), T0 + 99_000);
  // Another folder's newer session.
  const other = sessionDir("droid", dirs, "/elsewhere");
  mkdirSync(other, { recursive: true });
  writeFileSync(join(other, `${A}.jsonl`), "{}");
  at(join(other, `${A}.jsonl`), T0 + 99_000);

  assert.equal(findSession("droid", { dirs, cwd: CWD, startedMs: T0 }), C);
  assert.equal(findSession("droid", { dirs, cwd: CWD, startedMs: T0 + 60_000 }), null, "nothing written since it started");
  assert.equal(findSession("droid", { dirs, cwd: "/nowhere", startedMs: T0 }), null);
  assert.equal(findSession("droid", { dirs, cwd: null, startedMs: T0 }), null);
});

test("cursor: the newest chat folder for the workspace written since the agent started", () => {
  const h = home();
  const dirs = agentDirs({ HOME: h });
  const dir = sessionDir("cursor", dirs, CWD);
  for (const [id, ms] of [[A, T0 - 60_000], [B, T0 + 5_000], [C, T0 + 2_000]]) {
    mkdirSync(join(dir, id), { recursive: true });
    writeFileSync(join(dir, id, "store.db"), "");
    at(join(dir, id, "store.db"), ms);
    at(join(dir, id), Math.min(ms, T0 - 120_000));
  }
  // The chat written last is the one in use, even if its folder is older.
  assert.equal(findSession("cursor", { dirs, cwd: CWD, startedMs: T0 }), B);
  mkdirSync(join(dir, "not-a-chat id"));
  assert.equal(findSession("cursor", { dirs, cwd: CWD, startedMs: T0 }), B);
  assert.equal(findSession("cursor", { dirs, cwd: CWD, startedMs: T0 + 60_000 }), null);
  assert.equal(findSession("cursor", { dirs, cwd: "/nowhere", startedMs: T0 }), null);
});

// A Codex rollout under sessions/YYYY/MM/DD/ (its local date), as codex 0.171 writes it:
// session_meta, then instructions, then the first message as an item_completed event.
const rollout = (dirs, { id, cwd = CWD, start = T0 + 3_000, message = "fix the bug", old = false, written = start + 1_000 }) => {
  const d = new Date(start);
  const dir = join(dirs.codex, "sessions", String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0"));
  mkdirSync(dir, { recursive: true });
  const first = old
    ? { type: "event_msg", payload: { type: "user_message", message } }
    : { type: "event_msg", payload: { type: "item_completed", item: { type: "UserMessage", content: [{ type: "text", text: message }] } } };
  const lines = [
    { type: "session_meta", payload: { id, cwd, timestamp: new Date(start).toISOString() } },
    { type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "# AGENTS.md instructions" }] } },
    ...(message === null ? [] : [first]),
  ];
  const file = join(dir, `rollout-x-${id}.jsonl`);
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  at(file, written);
  return file;
};
const codexArgv = (prompt) => ["node", "/npm/codex/bin/codex.js", "--no-daemon", "-c", "features.hooks=false", ...(prompt ? [prompt] : [])];

test("Codex conversation verification skips a symlinked rollout but reads a regular file", POSIX_HARNESS, () => {
  const dirs = agentDirs({ CODEX_HOME: home() });
  const path = rollout(dirs, { id: A });
  const target = join(dirs.codex, "conversation.jsonl");
  renameSync(path, target);
  symlinkSync(target, path);
  assert.equal(codexConversation(A, { dirs }), null);
  rollout(dirs, { id: A, start: T0 + 86_400_000 });
  assert.equal(codexConversation(A, { dirs }).id, A);
});

test("a saved Codex fork needs one distinct child matching the source, folder and filename", () => {
  const dirs = agentDirs({ HOME: home() });
  const folder = join(dirs.codex, "fork");
  const day = join(dirs.codex, "sessions", "2026", "10", "31");
  mkdirSync(day, { recursive: true });
  const save = (fileId, id, parent, cwd, written = T0) => {
    const file = join(day, `rollout-test-${fileId}.jsonl`);
    writeFileSync(file, JSON.stringify({ type: "session_meta", payload: { id, cwd, forked_from_id: parent } }) + "\n");
    at(file, written);
  };
  const find = () => savedCodexFork(A, folder, T0, dirs);
  save(A, A, A, folder);
  save(B, B, A, join(folder, "other"));
  save(C, C, B, folder);
  assert.equal(find(), null);
  save(B, C, A, folder);
  assert.equal(find(), null);
  save(B, B, A, folder, T0 - 60_000);
  assert.equal(find(), null);
  assert.equal(savedCodexFork(A, folder, undefined, dirs), B, "older journals have no launch time");
  save(B, B, A, folder);
  assert.equal(find(), B);
  save(C, C, A, folder);
  assert.equal(find(), null, "ambiguous records must not complete a request");
});

test("codex: the one rollout in the folder, started since the process, whose first message is on its command line", () => {
  const dirs = agentDirs({ HOME: home() });
  rollout(dirs, { id: A, message: "$review the branch" });
  rollout(dirs, { id: B, message: "something else" });
  rollout(dirs, { id: C, cwd: "/elsewhere", message: "$review the branch" });
  const find = (extra = {}) => findSession("codex", { dirs, cwd: CWD, startedMs: T0, argv: codexArgv("$review the branch"), ...extra });
  assert.equal(find(), A);
  assert.equal(find({ argv: codexArgv(null) }), null, "no message on the command line: nothing to match");
  assert.equal(find({ argv: null }), null);
  assert.equal(find({ startedMs: null }), null, "no start time: no window to look in");
  assert.equal(find({ cwd: "/nowhere" }), null);
  assert.equal(find({ startedMs: T0 + 10_000 }), null, "started before the process");
  assert.equal(find({ startedMs: T0 - 5 * 60_000 }), null, "started long after the process");
});

test("codex: two rollouts with the same first message find nothing", () => {
  const dirs = agentDirs({ HOME: home() });
  rollout(dirs, { id: A, message: "go" });
  rollout(dirs, { id: B, start: T0 + 6_000, message: "go" });
  assert.equal(findSession("codex", { dirs, cwd: CWD, startedMs: T0, argv: codexArgv("go") }), null);
});

test("codex: a rollout with no message yet, or an old one only touched since, finds nothing", () => {
  const dirs = agentDirs({ HOME: home() });
  rollout(dirs, { id: A, message: null });
  rollout(dirs, { id: B, start: T0 - 60 * 60_000, written: T0 + 5_000, message: "go" });
  assert.equal(findSession("codex", { dirs, cwd: CWD, startedMs: T0, argv: codexArgv("go") }), null);
});

test("codex: a profile, model or config value is never taken for the first message", () => {
  const dirs = agentDirs({ HOME: home() });
  rollout(dirs, { id: A, message: "work" });
  for (const argv of [
    ["codex", "--profile", "work"],
    ["codex", "-p", "work"],
    ["codex", "-m", "work"],
    ["codex", "--model=work"],
    ["codex", "-c", "work"],
    ["codex", "--enable", "work", "--no-daemon"],
    ["node", "/npm/codex/bin/codex.js", "-C", "/x", "--sandbox", "work"],
  ]) assert.equal(findSession("codex", { dirs, cwd: CWD, startedMs: T0, argv }), null, argv.join(" "));
  assert.equal(findSession("codex", { dirs, cwd: CWD, startedMs: T0, argv: ["codex", "-p", "dev", "work"] }), A);
});

test("codex: an explicitly resumed saved conversation is matched by id in its original folder", () => {
  const dirs = agentDirs({ HOME: home() });
  const old = T0 - 30 * 24 * 60 * 60_000;
  rollout(dirs, { id: A, start: old, message: "old task", written: old + 1_000 });
  rollout(dirs, { id: C, start: old, message: null, written: old + 1_000 });
  const other = join(home(), "elsewhere");
  const find = (argv, extra = {}) => findSession("codex", { dirs, cwd: CWD, startedMs: T0, argv, ...extra });
  assert.equal(find(["codex", "resume", "--no-daemon", A]), A);
  assert.equal(find(["codex", "resume", A]), A);
  assert.equal(find(["node", "/npm/codex/bin/codex.js", "resume", "--no-daemon", A]), A, "npm launcher");
  assert.equal(find(["codex", "resume", "--no-daemon", A.toUpperCase()]), A, "canonical id");
  assert.equal(find(["codex", "resume", "--no-daemon", A], { startedMs: null }), A, "no start window for an explicit id");
  assert.equal(find(["codex", "resume", "--no-daemon", B]), null, "no saved conversation");
  assert.equal(find(["codex", "resume", "--no-daemon", C]), null, "a rollout without a message");
  assert.equal(find(["codex", "resume", "--last"]), null, "no explicit id");
  assert.equal(find(["codex", "resume"]), null);
  // The saved conversation must be in the folder the live process runs in.
  assert.equal(find(["codex", "resume", "--no-daemon", A], { cwd: other }), null);
  const mismatched = agentDirs({ HOME: home() });
  rollout(mismatched, { id: A, cwd: other, start: old, message: "other folder" });
  assert.equal(findSession("codex", { dirs: mismatched, cwd: CWD, startedMs: T0, argv: ["codex", "resume", "--no-daemon", A] }), null);
});

test("codex: the prompt on the command line, and none when it can't be told", () => {
  assert.equal(codexPrompt(["codex", "fix it"]), "fix it");
  assert.equal(codexPrompt(codexArgv("fix it")), "fix it");
  assert.equal(codexPrompt(["codex", "fix it", "--no-daemon", "-m", "o3"]), "fix it", "options after the prompt");
  assert.equal(codexPrompt(["codex", "-mo3", "--", "-p"]), "-p", "a prompt after --");
  assert.equal(codexPrompt(["C:\\npm\\codex.exe", "--yolo", "go"]), "go");
  assert.equal(codexPrompt(["codex"]), null);
  assert.equal(codexPrompt(["codex", "--profile", "work"]), null);
  assert.equal(codexPrompt(["codex", "resume", "--last", "go"]), null, "a resume");
  assert.equal(codexPrompt(["codex", "fork", "go"]), null, "a fork");
  assert.equal(codexPrompt(["codex", "exec", "go"]), null, "a one-shot run");
  assert.equal(codexPrompt(["codex", "--some-new-option", "work", "go"]), null, "an option Revive doesn't know may take a value");
  assert.equal(codexPrompt(["codex", "-i", "a.png", "go"]), null, "-i takes any number of files");
  assert.equal(codexPrompt(["codex", "one", "two"]), null);
  assert.equal(codexPrompt(["codex", "  "]), null);
  assert.equal(codexPrompt(null), null);
});

test("codex: a rollout in the folder with no first message yet holds off a match", () => {
  // Two Codex started together with the same prompt: A's rollout has its
  // message, B's only its session_meta. B's terminal must not be given A's.
  const dirs = agentDirs({ HOME: home() });
  rollout(dirs, { id: A, message: "go" });
  rollout(dirs, { id: B, start: T0 + 4_000, message: null });
  const find = () => findSession("codex", { dirs, cwd: CWD, startedMs: T0, argv: codexArgv("go") });
  assert.equal(find(), null);
  // Once B has written its message, each has its own.
  rollout(dirs, { id: B, start: T0 + 4_000, message: "something else" });
  assert.equal(find(), A);
});

test("codex: a rollout not even started yet holds off a match", () => {
  const dirs = agentDirs({ HOME: home() });
  rollout(dirs, { id: A, message: "go" });
  const d = new Date(T0 + 3_000);
  const empty = join(dirs.codex, "sessions", String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0"), `rollout-x-${B}.jsonl`);
  writeFileSync(empty, "");
  at(empty, T0 + 4_000);
  assert.equal(findSession("codex", { dirs, cwd: CWD, startedMs: T0, argv: codexArgv("go") }), null);
});

test("codex: a pending rollout in another folder or from long before doesn't hold off a match", () => {
  const dirs = agentDirs({ HOME: home() });
  rollout(dirs, { id: A, message: "go" });
  rollout(dirs, { id: B, cwd: "/elsewhere", message: null });
  rollout(dirs, { id: C, start: T0 - 60 * 60_000, written: T0 + 5_000, message: null });
  assert.equal(findSession("codex", { dirs, cwd: CWD, startedMs: T0, argv: codexArgv("go") }), A);
});

test("codex: a rollout in the folder started after the start window finds nothing (herdr-mods)", () => {
  // `/new` or `/clear` in the same process, minutes in: the command line still
  // names the first conversation, which is no longer the one running. A later
  // Codex in the same folder looks the same, so either way nothing is found.
  const dirs = agentDirs({ HOME: home() });
  rollout(dirs, { id: A, message: "go" });
  const find = () => findSession("codex", { dirs, cwd: CWD, startedMs: T0, argv: codexArgv("go") });
  assert.equal(find(), A);
  rollout(dirs, { id: B, start: T0 + 10 * 60_000, message: "next task" });
  assert.equal(find(), null);
  // One started after the window in another folder is another process's.
  const other = agentDirs({ HOME: home() });
  rollout(other, { id: A, message: "go" });
  rollout(other, { id: B, cwd: "/elsewhere", start: T0 + 10 * 60_000, message: "next task" });
  assert.equal(findSession("codex", { dirs: other, cwd: CWD, startedMs: T0, argv: codexArgv("go") }), A);
});

test("codex: the older user_message event and CODEX_HOME", () => {
  const dirs = agentDirs({ HOME: home(), CODEX_HOME: join(home(), "codex-home") });
  rollout(dirs, { id: A, message: "go", old: true });
  assert.equal(findSession("codex", { dirs, cwd: CWD, startedMs: T0, argv: codexArgv("go") }), A);
});

test("an agent without a finder finds nothing", () => {
  assert.equal(findSession("vim", { dirs: agentDirs({ HOME: home() }) }), null);
});

// A Claude Code transcript: the project it is filed under, and its lines.
const transcript = (dirs, project, id, lines) => {
  mkdirSync(join(dirs.claude, "projects", project), { recursive: true });
  writeFileSync(join(dirs.claude, "projects", project, `${id}.jsonl`), lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n");
};

test("claude: the folder a session started in is the first cwd its transcript records", () => {
  const dirs = agentDirs({ HOME: home() });
  transcript(dirs, "-Users-me-code-my-app", A, [{ type: "mode" }, "{half a line", "\"a string\"", "null", { cwd: CWD }, { cwd: "/Users/me/code/my.app/sub" }]);
  assert.deepEqual(claudeStartFolder({ dirs, session: A, cwd: CWD }), { cwd: CWD });
  // sessions/<pid>.json and the terminal say where it is now; --resume looks
  // only where the conversation is filed, under the folder it started in.
  assert.deepEqual(claudeStartFolder({ dirs, session: A, cwd: "/Users/me/code/my.app/sub" }), { cwd: CWD }, "moved");
  assert.deepEqual(claudeStartFolder({ dirs, session: A }), { cwd: CWD }, "no current folder: found by searching");
});

test("claude: the folder is never taken from the name the transcript is filed under", () => {
  const dirs = agentDirs({ HOME: home() });
  // /Users/me/code/my-app and /Users/me/code/my.app are both -Users-me-code-my-app.
  transcript(dirs, "-Users-me-code-my-app", A, [{ cwd: "/Users/me/code/my-app" }]);
  assert.deepEqual(claudeStartFolder({ dirs, session: A, cwd: CWD }), { cwd: "/Users/me/code/my-app" });
});

test("claude: an entry past the first piece read is still found", () => {
  const dirs = agentDirs({ HOME: home() });
  transcript(dirs, "-Users-me-code-my-app", A, [{ type: "summary", text: "x".repeat(100_000) }, { cwd: CWD }]);
  assert.deepEqual(claudeStartFolder({ dirs, session: A }), { cwd: CWD });
});

// Past 200 characters Claude Code shortens a project's name and adds a hash.
const LONG = "/Users/me/code/" + "a".repeat(100) + "/" + "b".repeat(100) + "/café.app";
const LONG_PROJECT = "-Users-me-code-" + "a".repeat(100) + "-" + "b".repeat(84) + "-i1o417";

test("claude: a project is named as Claude Code names it, shortened past 200 characters", () => {
  assert.equal(claudeProject(CWD), "-Users-me-code-my-app");
  assert.equal(claudeProject("/" + "x".repeat(199)), "-" + "x".repeat(199), "200: kept whole");
  assert.equal(claudeProject("/" + "x".repeat(200)), "-" + "x".repeat(199) + "-d0i18x", "201: shortened");
  assert.equal(claudeProject(LONG), LONG_PROJECT);
});

test("claude: a session in a folder with a long path is found and keeps its folder", () => {
  const dirs = agentDirs({ HOME: home() });
  transcript(dirs, LONG_PROJECT, A, [{ cwd: LONG }]);
  assert.deepEqual(claudeStartFolder({ dirs, session: A, cwd: LONG }), { cwd: LONG });
  assert.deepEqual(claudeStartFolder({ dirs, session: A, cwd: CWD }), { cwd: LONG }, "moved");
  // Filed under the long name cut at 200 without the hash: not where --resume looks.
  transcript(dirs, LONG_PROJECT.slice(0, 200), B, [{ cwd: LONG }]);
  assert.match(claudeStartFolder({ dirs, session: B, cwd: LONG }).why, /doesn't say which folder/);
});

test("claude: two long folders that share their first 200 characters keep their own sessions", () => {
  const dirs = agentDirs({ HOME: home() });
  const other = LONG.replace("café.app", "other");
  assert.equal(claudeProject(other).slice(0, 200), LONG_PROJECT.slice(0, 200));
  assert.notEqual(claudeProject(other), LONG_PROJECT);
  transcript(dirs, claudeProject(other), A, [{ cwd: other }]);
  assert.deepEqual(claudeStartFolder({ dirs, session: A, cwd: LONG }), { cwd: other }, "moved");
  // Filed under one folder's name, started in the other: not where --resume looks.
  transcript(dirs, LONG_PROJECT, B, [{ cwd: other }]);
  assert.match(claudeStartFolder({ dirs, session: B, cwd: LONG }).why, /doesn't say which folder/);
});

test("claude: no transcript, or one that doesn't say its folder, is not resumable", () => {
  const dirs = agentDirs({ HOME: home() });
  assert.match(claudeStartFolder({ dirs, session: A, cwd: CWD }).why, /no message yet/);
  // The first cwd is the one that counts, even when a later one would fit.
  transcript(dirs, "-elsewhere", B, [{ cwd: "/somewhere/else" }, { cwd: "/elsewhere" }]);
  assert.match(claudeStartFolder({ dirs, session: B, cwd: CWD }).why, /doesn't say which folder/);
  transcript(dirs, "-x", C, [{ type: "mode" }, { cwd: "x" }]);
  assert.match(claudeStartFolder({ dirs, session: C }).why, /doesn't say which folder/, "relative");
  assert.match(claudeStartFolder({ dirs, session: "bad id", cwd: CWD }).why, /malformed/);
});

test("Grok's session is the one active_sessions.json lists for its process", () => {
  const h = home();
  mkdirSync(join(h, ".grok"), { recursive: true });
  writeFileSync(join(h, ".grok", "active_sessions.json"), JSON.stringify([
    { session_id: A, pid: 4242, cwd: "/w" },
    { session_id: B, pid: 77, cwd: "/w" },
  ]));
  const dirs = agentDirs({ HOME: h });
  assert.equal(findSession("grok", { dirs, pid: 4242 }), A);
  assert.equal(findSession("grok", { dirs, pid: 1 }), null);
  assert.equal(findSession("grok", { dirs: agentDirs({ HOME: home() }), pid: 4242 }), null);
  assert.equal(agentDirs({ HOME: h, GROK_HOME: "/g" }).grok, "/g");
});
