// Factory Droid and Cursor CLI: recognized, their flags carried, their
// sessions resumed (and forked where the agent can), their hook payloads read.

import { test } from "node:test";
import assert from "node:assert/strict";
import { agentKey, carriedFlags, attendedFlags, command, canFork, hookPayload, endAction, isOneShot, readRecord, validId } from "../mods/revive/lib/core.js";

const ID = "5f1d6a52-8c39-4a0e-9b0d-2a7c1e9f0b11";

test("droid is known by its command line and its report", () => {
  assert.equal(agentKey(null, ["droid"]), "droid");
  assert.equal(agentKey(null, ["/Users/me/.local/bin/droid", "--auto", "high"]), "droid");
  assert.equal(agentKey(null, ["node", "/opt/factory/bin/droid"]), "droid");
  assert.equal(agentKey("droid"), "droid");
});

test("cursor-agent is known by its command line and its report", () => {
  assert.equal(agentKey(null, ["cursor-agent", "--force"]), "cursor");
  assert.equal(agentKey(null, ["/Users/me/.local/bin/cursor-agent"]), "cursor");
  // The installer's launcher execs its bundled node on the versioned index.js.
  assert.equal(agentKey(null, ["/Users/me/.local/share/cursor-agent/versions/2026.10.1-abc/node", "--use-system-ca", "/Users/me/.local/share/cursor-agent/versions/2026.10.1-abc/index.js"]), "cursor");
  assert.equal(agentKey("cursor-agent"), "cursor");
  assert.equal(agentKey("cursor"), "cursor");
});

test("`agent` is Cursor only when its path or its report says so", () => {
  assert.equal(agentKey(null, ["/Users/me/.local/share/cursor-agent/versions/1/agent"]), "cursor");
  assert.equal(agentKey(null, ["/opt/cursor/bin/agent", "--yolo"]), "cursor");
  assert.equal(agentKey("cursor", ["agent"]), "cursor", "a bare `agent` that reports itself as Cursor");
  assert.equal(agentKey(null, ["agent"]), null, "a bare `agent` could be anything");
  assert.equal(agentKey(null, ["/usr/local/bin/agent", "--model", "x"]), null);
  assert.equal(agentKey(null, ["ssh-agent", "-s"]), null);
  assert.equal(agentKey(null, ["/usr/bin/gpg-agent", "--daemon"]), null);
  assert.equal(agentKey(null, ["node", "/home/me/my-agent/index.js"]), null);
  assert.equal(agentKey(null, ["/bin/zsh", "-l"]), null);
});

test("droid carries only its interactive flags; exec-only flags read as a prompt", () => {
  // Interactive droid 1.1.0 takes --auto, --settings, --append-system-prompt(-file),
  // --use-spec and --disable-builtin-skills. --skip-permissions-unsafe, -m and the
  // reasoning/tool flags are `droid exec` only: interactive droid reads them as the prompt.
  assert.deepEqual(
    carriedFlags("droid", ["droid", "--auto", "medium", "--use-spec", "--resume", "old", "fix the bug"]),
    ["--auto", "medium", "--use-spec"],
  );
  assert.deepEqual(carriedFlags("droid", ["droid", "--skip-permissions-unsafe", "-m", "gpt-5", "--reasoning-effort", "high"]), []);
  // Its autonomy comes back; a settings file (hooks) and extra instructions never do.
  assert.deepEqual(carriedFlags("droid", ["droid", "--auto", "high"]), ["--auto", "high"]);
  assert.deepEqual(carriedFlags("droid", ["droid", "--settings", "/s.json", "--cwd", "/elsewhere", "-w", "tree", "--fork", "y"]), []);
  assert.deepEqual(carriedFlags("droid", ["droid", "--append-system-prompt-file", "/p.md", "--disable-builtin-skills"]), ["--disable-builtin-skills"]);
  assert.deepEqual(carriedFlags("droid", ["droid", "constructor"]), []);
});

test("cursor carries force, model, sandbox and mode, and never MCP approval, a key or a header", () => {
  assert.deepEqual(
    carriedFlags("cursor", ["cursor-agent", "-f", "--model", "gpt-5", "--sandbox", "disabled", "--resume", "old", "write tests"]),
    ["-f", "--model", "gpt-5", "--sandbox", "disabled"],
  );
  // cursor-agent 2026.10.22 has --model but no -m. --approve-mcps starts MCP servers unasked.
  assert.deepEqual(carriedFlags("cursor", ["agent", "--yolo", "--force", "--model", "sonnet-4", "--approve-mcps", "--plan"]), ["--yolo", "--force", "--model", "sonnet-4", "--plan"]);
  assert.deepEqual(carriedFlags("cursor", ["cursor-agent", "--plugin-dir", "/x", "--mode=ask"]), ["--mode=ask"]);
  assert.deepEqual(carriedFlags("cursor", ["cursor-agent", "--api-key", "sk-secret", "-H", "Authorization: x", "--print", "-p", "hi", "--mode=ask"]), ["--mode=ask"]);
  assert.deepEqual(
    carriedFlags("cursor", ["/x/cursor-agent/versions/1/node", "--use-system-ca", "/x/cursor-agent/versions/1/index.js", "--model", "gpt-5", "do it"]),
    ["--model", "gpt-5"],
  );
  assert.deepEqual(carriedFlags("cursor", ["cursor-agent", "--force", "go"]), ["--force"]);
});

test("resume commands are built exactly", () => {
  assert.deepEqual(command({ agent: "droid", session: ID, flags: ["--auto", "low"] }, "resume"), ["droid", "--auto", "low", "--resume", ID]);
  assert.deepEqual(command({ agent: "cursor", session: ID, flags: ["--model", "gpt-5"] }, "resume"), ["cursor-agent", "--model", "gpt-5", "--resume", ID]);
  // A record's flags pass the carry list again: a bypass stays, a plugin folder goes.
  assert.deepEqual(command({ agent: "cursor", session: ID, flags: ["--force", "--plugin-dir", "/p", "--model", "gpt-5"] }, "resume"), ["cursor-agent", "--force", "--model", "gpt-5", "--resume", ID]);
  assert.equal(command({ agent: "cursor", session: "bad id" }, "resume"), null);
});

test("droid forks with --fork; Cursor has no fork", () => {
  assert.deepEqual(command({ agent: "droid", session: ID, flags: ["--auto", "low"] }, "fork"), ["droid", "--auto", "low", "--fork", ID]);
  assert.equal(command({ agent: "cursor", session: ID, flags: [] }, "fork"), null);
  assert.equal(canFork("claude"), true);
  assert.equal(canFork("codex"), true);
  assert.equal(canFork("droid"), true);
  assert.equal(canFork("cursor"), false);
  assert.equal(canFork("vim"), false);
});

test("hook payloads read the same for every agent", () => {
  // Claude Code, Codex and Droid: Claude's format.
  assert.deepEqual(
    hookPayload({ hook_event_name: "SessionStart", session_id: ID, cwd: "/w", transcript_path: "/Users/me/.factory/projects/-w/x.jsonl", source: "startup" }),
    { event: "SessionStart", session: ID, cwd: "/w", reason: null, transcript: "/Users/me/.factory/projects/-w/x.jsonl", argv: null, agent: "droid" },
  );
  assert.equal(hookPayload({ hook_event_name: "SessionStart", session_id: ID, transcript_path: "/Users/me/.claude/projects/-w/x.jsonl" }).agent, "claude");
  assert.equal(hookPayload({ hook_event_name: "SessionStart", session_id: ID, transcript_path: "/Users/me/.codex/sessions/x.jsonl" }).agent, "codex");
  // pi's extension: Claude's format, plus its command line.
  const pi = hookPayload({ hook_event_name: "SessionStart", session_id: ID, transcript_path: "/Users/me/.pi/agent/sessions/x.jsonl", argv: ["pi", "--model", "m"] });
  assert.equal(pi.agent, "pi");
  assert.deepEqual(pi.argv, ["pi", "--model", "m"]);
  // Cursor: camelCase events, the chat as conversation_id, the folder as workspace_roots.
  assert.deepEqual(
    hookPayload({ hook_event_name: "sessionStart", conversation_id: ID, generation_id: ID, workspace_roots: ["/w"], cursor_version: "2026.10.1", transcript_path: null }),
    { event: "SessionStart", session: ID, cwd: "/w", reason: null, transcript: null, argv: null, agent: "cursor" },
  );
  assert.deepEqual(
    hookPayload({ hook_event_name: "sessionEnd", session_id: ID, conversation_id: ID, reason: "completed", cursor_version: "x" }),
    { event: "SessionEnd", session: ID, cwd: null, reason: "completed", transcript: null, argv: null, agent: "cursor" },
  );
  assert.equal(hookPayload({}).session, null);
  assert.equal(hookPayload(null).event, null);
});

test("how each agent's SessionEnd reasons are taken", () => {
  for (const key of ["claude", "codex", "droid"]) {
    assert.equal(endAction(key, "prompt_input_exit"), "forget", key);
    assert.equal(endAction(key, "logout"), "forget", key);
    assert.equal(endAction(key, "other"), "keep", key);
    assert.equal(endAction(key, "clear"), "ignore", key);
    assert.equal(endAction(key, "resume"), "ignore", key);
  }
  assert.equal(endAction("cursor", "completed"), "forget");
  assert.equal(endAction("cursor", "user_close"), "forget");
  assert.equal(endAction("cursor", "aborted"), "keep");
  assert.equal(endAction("cursor", "error"), "keep");
  assert.equal(endAction("cursor", "window_close"), "keep");
  assert.equal(endAction("cursor", undefined), "keep");
});

test("droid exec and cursor-agent -p answer and quit: no session to bring back", () => {
  assert.equal(isOneShot("droid", ["droid", "exec", "fix it"]), true);
  assert.equal(isOneShot("droid", ["droid", "--auto", "high"]), false);
  assert.equal(isOneShot("cursor", ["cursor-agent", "-p", "fix it"]), true);
  assert.equal(isOneShot("cursor", ["cursor-agent", "--print", "fix it"]), true);
  assert.equal(isOneShot("cursor", ["cursor-agent", "--force"]), false);
});

// ── Copilot CLI ─────────────────────────────────────────────────────────────

test("copilot is known by its command line and its report, never as gh's argument", () => {
  assert.equal(agentKey(null, ["copilot"]), "copilot");
  assert.equal(agentKey(null, ["/opt/homebrew/bin/copilot", "--model", "gpt-5"]), "copilot");
  assert.equal(agentKey(null, ["node", "/usr/local/lib/node_modules/@github/copilot/bin/copilot"]), "copilot");
  assert.equal(agentKey("copilot"), "copilot");
  assert.equal(agentKey(null, ["gh", "copilot", "suggest"]), null);
  assert.equal(agentKey(null, ["vim", "copilot"]), null);
});

test("copilot carries its model, mode and tool rules, and never folders, MCP configs or plugins", () => {
  assert.deepEqual(
    carriedFlags("copilot", ["copilot", "--model", "gpt-5", "--allow-all-tools", "--allow-tool", "shell(git:*)", "write", "--add-dir", "/x", "-i", "fix it"]),
    ["--model", "gpt-5", "--allow-all-tools", "--allow-tool", "shell(git:*)", "write"],
  );
  assert.deepEqual(carriedFlags("copilot", ["copilot", "--additional-mcp-config", "@/m.json", "--plugin-dir", "/p", "--resume", "old", "--mode=plan", "--agent", "../x"]), ["--mode=plan"]);
  assert.deepEqual(carriedFlags("copilot", ["node", "/x/bin/copilot", "--yolo", "--agent", "reviewer"]), ["--yolo", "--agent", "reviewer"]);
});

test("copilot resumes with --resume and has no fork", () => {
  assert.deepEqual(command({ agent: "copilot", session: ID, flags: ["--model", "gpt-5"] }, "resume"), ["copilot", "--model", "gpt-5", "--resume", ID]);
  assert.deepEqual(command({ agent: "copilot", session: ID, flags: ["--yolo", "--model", "gpt-5"] }, "resume", { unattended: true }), ["copilot", "--model", "gpt-5", "--resume", ID]);
  assert.equal(command({ agent: "copilot", session: ID, flags: [] }, "fork"), null);
  assert.equal(canFork("copilot"), false);
});

test("copilot's SessionEnd: complete forgets, user_exit is settled, the rest is kept", () => {
  assert.equal(endAction("copilot", "complete"), "forget");
  assert.equal(endAction("copilot", "user_exit"), "settle");
  for (const reason of ["abort", "error", "timeout", undefined]) assert.equal(endAction("copilot", reason), "keep");
});

test("copilot -p, --acp and its subcommands answer and quit", () => {
  assert.equal(isOneShot("copilot", ["copilot", "-p", "fix it"]), true);
  assert.equal(isOneShot("copilot", ["copilot", "--prompt=fix it"]), true);
  assert.equal(isOneShot("copilot", ["copilot", "--acp"]), true);
  assert.equal(isOneShot("copilot", ["copilot", "login"]), true);
  assert.equal(isOneShot("copilot", ["copilot", "--model", "gpt-5"]), false);
  assert.equal(isOneShot("copilot", ["copilot", "-i", "fix it"]), false);
});

test("muse is known by its launcher, its versioned binary and its report, never as an argument", () => {
  assert.equal(agentKey(null, ["muse"]), "muse");
  assert.equal(agentKey(null, ["/Users/me/.local/bin/muse", "--model", "m"]), "muse");
  assert.equal(agentKey(null, ["/Users/me/.local/bin/muse-bin-1.4.24-R9131.1", "resume", ID]), "muse");
  assert.equal(agentKey("muse"), "muse");
  assert.equal(agentKey(null, ["vim", "muse"]), null);
  assert.equal(agentKey(null, ["museum"]), null);
  assert.equal(agentKey(null, ["muse-bin"]), null);
});

test("muse carries its model, effort and approval mode, and never a workspace, config or preset", () => {
  assert.deepEqual(carriedFlags("muse", ["muse", "--model", "m1", "--reasoning-effort", "high", "--workspace", "/x", "-c", "k=v", "--preset", "miniswe", "--approval-mode", "on-request", "fix it"]),
    ["--model", "m1", "--reasoning-effort", "high", "--approval-mode", "on-request"]);
  assert.deepEqual(carriedFlags("muse", ["muse-bin-1.4.24-R1", "--effort", "max", "resume", ID]), ["--effort", "max"]);
});

test("muse's approval mode never comes back unattended", () => {
  assert.deepEqual(attendedFlags("muse", ["--model", "m1", "--approval-mode", "never"]), { kept: ["--model", "m1"], dropped: ["--approval-mode never"] });
  assert.deepEqual(attendedFlags("muse", ["--approval-mode", "on-request"]), { kept: ["--approval-mode", "on-request"], dropped: [] });
});

test("muse resumes with `muse resume <id>` and has no fork", () => {
  const rec = { agent: "muse", session: ID, flags: ["--model", "m1", "--approval-mode", "never"] };
  assert.deepEqual(command(rec), ["muse", "--model", "m1", "--approval-mode", "never", "resume", ID]);
  assert.deepEqual(command(rec, "resume", { unattended: true }), ["muse", "--model", "m1", "resume", ID]);
  assert.equal(command(rec, "fork"), null);
  assert.equal(canFork("muse"), false);
});

test("muse's SessionEnd is settled, except a clear or resume inside it", () => {
  assert.equal(endAction("muse", "other"), "settle");
  assert.equal(endAction("muse", "logout"), "settle");
  assert.equal(endAction("muse", "clear"), "ignore");
  assert.equal(endAction("muse", "resume"), "ignore");
});

test("muse's subcommands answer and quit; resume and a first prompt don't", () => {
  assert.equal(isOneShot("muse", ["muse", "exec", "fix it"]), true);
  assert.equal(isOneShot("muse", ["muse", "--model", "m1", "sessions", "--json"]), true);
  assert.equal(isOneShot("muse", ["muse", "--model", "exec", "fix it"]), false, "a model named exec");
  assert.equal(isOneShot("muse", ["muse-bin-1.4.24-R1", "resume", ID]), false);
  assert.equal(isOneShot("muse", ["muse", "fix the tests"]), false);
});

// ── Antigravity CLI (agy) ───────────────────────────────────────────────────

test("agy is known by its binary and its report, never as an argument", () => {
  assert.equal(agentKey(null, ["agy"]), "agy");
  assert.equal(agentKey(null, ["C:\\Users\\me\\AppData\\Local\\agy\\bin\\agy.EXE", "--model", "m1"]), "agy");
  assert.equal(agentKey(null, ["/usr/local/bin/agy", "--mode", "plan"]), "agy");
  assert.equal(agentKey("antigravity"), "agy");
  assert.equal(agentKey("agy"), "agy");
  assert.equal(agentKey("antigravity-cli"), "agy");
  assert.equal(agentKey(null, ["vim", "agy"]), null);
});

test("agy carries model, effort, mode, sandbox and agent, and drops bypasses unattended", () => {
  assert.deepEqual(
    carriedFlags("agy", ["agy", "--model", "gemini-4", "--effort", "high", "--mode", "auto", "--sandbox", "--agent", "reviewer", "--dangerously-skip-permissions", "--add-dir", "/x", "fix it"]),
    ["--model", "gemini-4", "--effort", "high", "--mode", "auto", "--sandbox", "--agent", "reviewer", "--dangerously-skip-permissions"],
  );
  // --dangerously-skip-permissions is still carried manually, omitted unattended.
  assert.deepEqual(
    carriedFlags("agy", ["agy", "--dangerously-skip-permissions", "--mode", "plan", "--conversation", ID]),
    ["--dangerously-skip-permissions", "--mode", "plan"],
  );
  assert.deepEqual(
    attendedFlags("agy", ["--model", "gemini-4", "--sandbox", "--mode", "plan", "--mode", "auto", "--dangerously-skip-permissions"]),
    { kept: ["--model", "gemini-4", "--sandbox", "--mode", "plan"], dropped: ["--mode auto", "--dangerously-skip-permissions"] },
  );
  assert.deepEqual(
    attendedFlags("agy", ["--mode", "accept-edits"]),
    { kept: [], dropped: ["--mode accept-edits"] },
  );
});

test("agy resumes with --conversation <id> and has no fork", () => {
  const rec = { agent: "agy", session: ID, flags: ["--model", "gemini-4", "--dangerously-skip-permissions", "--mode", "auto"] };
  assert.deepEqual(command(rec), ["agy", "--model", "gemini-4", "--dangerously-skip-permissions", "--mode", "auto", "--conversation", ID]);
  assert.deepEqual(command(rec, "resume", { unattended: true }), ["agy", "--model", "gemini-4", "--conversation", ID]);
  assert.equal(command(rec, "fork"), null);
  assert.equal(canFork("agy"), false);
});

test("agy one-shot flags (-p, --print, --prompt, acp, --input-format) are skipped", () => {
  assert.equal(isOneShot("agy", ["agy", "-p", "hi"]), true);
  assert.equal(isOneShot("agy", ["agy", "--print", "hi"]), true);
  assert.equal(isOneShot("agy", ["agy", "--prompt", "hi"]), true);
  assert.equal(isOneShot("agy", ["agy", "acp"]), true);
  assert.equal(isOneShot("agy", ["agy", "--input-format", "stream-json"]), true);
  assert.equal(isOneShot("agy", ["agy", "--model", "gemini-4", "fix the tests"]), false);
});

test("agy's camelCase hook payload reads conversationId and falls back to workspacePaths[0]", () => {
  assert.deepEqual(
    hookPayload({
      hookEventName: "SessionStart",
      conversationId: ID,
      workspacePaths: ["/w"],
      transcriptPath: "/Users/me/.gemini/antigravity-cli/brain/id/.system_generated/logs/transcript.jsonl",
      modelName: "gemini-4",
    }),
    {
      event: "SessionStart",
      session: ID,
      cwd: "/w",
      reason: null,
      transcript: "/Users/me/.gemini/antigravity-cli/brain/id/.system_generated/logs/transcript.jsonl",
      argv: null,
      agent: "agy",
    },
  );
  assert.equal(hookPayload({ hookEventName: "Stop", conversationId: ID, cwd: "/explicit", workspacePaths: ["/fallback"] }).cwd, "/explicit");
  assert.equal(endAction("agy", undefined), "keep");
});

test("grok is known by its name as the first word or its report, never as an argument", () => {
  assert.equal(agentKey(null, ["grok"]), "grok");
  assert.equal(agentKey(null, ["/Users/me/.local/bin/grok", "-m", "grok-4.7"]), "grok");
  assert.equal(agentKey("grok"), "grok");
  assert.equal(agentKey(null, ["vim", "grok"]), null);
  assert.equal(agentKey(null, ["grokker"]), null);
});

test("grok carries its model, effort, permission mode, sandbox, and never an agent definition, session id, folder or prompt file", () => {
  assert.deepEqual(carriedFlags("grok", ["grok", "-m", "grok-4.7", "--reasoning-effort", "high", "--permission-mode", "plan", "--sandbox", "strict", "--agent", "reviewer.md", "-s", ID, "--add-dir", "/x", "--system-prompt-file", "/p", "fix it"]),
    ["-m", "grok-4.7", "--reasoning-effort", "high", "--permission-mode", "plan", "--sandbox", "strict"]);
  assert.deepEqual(carriedFlags("grok", ["grok", "--sandbox", "../x"]), []);
});

test("grok's approval bypasses never come back unattended", () => {
  assert.deepEqual(attendedFlags("grok", ["--always-approve", "--permission-mode", "bypassPermissions", "-m", "m1"]),
    { kept: ["-m", "m1"], dropped: ["--always-approve", "--permission-mode bypassPermissions"] });
  assert.deepEqual(attendedFlags("grok", ["--permission-mode", "auto"]).dropped, ["--permission-mode auto"]);
  assert.deepEqual(attendedFlags("grok", ["--permission-mode", "plan"]), { kept: ["--permission-mode", "plan"], dropped: [] });
});

test("grok resumes with `grok --resume <id>` and forks with --fork-session", () => {
  const rec = { agent: "grok", session: ID, flags: ["-m", "m1", "--always-approve"] };
  assert.deepEqual(command(rec), ["grok", "-m", "m1", "--always-approve", "--resume", ID]);
  assert.deepEqual(command(rec, "resume", { unattended: true }), ["grok", "-m", "m1", "--resume", ID]);
  assert.deepEqual(command(rec, "fork"), ["grok", "-m", "m1", "--always-approve", "--resume", ID, "--fork-session"]);
  assert.equal(canFork("grok"), true);
});

test("grok's SessionEnd is settled by whether the terminal outlived it", () => {
  assert.equal(endAction("grok", "other"), "settle");
  assert.equal(endAction("grok", undefined), "settle");
});

test("grok's single-turn runs answer and quit; a first prompt doesn't", () => {
  assert.equal(isOneShot("grok", ["grok", "-p", "fix it"]), true);
  assert.equal(isOneShot("grok", ["grok", "--single", "fix it"]), true);
  assert.equal(isOneShot("grok", ["grok", "--prompt-file", "/p"]), true);
  assert.equal(isOneShot("grok", ["grok", "--output-format", "json", "x"]), true);
  assert.equal(isOneShot("grok", ["grok", "fix the tests"]), false);
});

test("grok's hook input names the session sessionId beside Claude Code's event key; Copilot's camelCase input still doesn't count", () => {
  const p = hookPayload({ hookEventName: "session_start", hook_event_name: "SessionStart", sessionId: ID, cwd: "/w", workspaceRoot: "/w" });
  assert.equal(p.event, "SessionStart");
  assert.equal(p.session, ID);
  assert.equal(p.cwd, "/w");
  assert.equal(hookPayload({ hookEventName: "sessionStart", sessionId: ID }).session, null);
});

test("Grok drops relative agent definition names from stored flags", () => {
  for (const name of ["reviewer", "reviewer.md"]) {
    const rec = readRecord({
      "revive.agent": "grok", "revive.session": ID,
      "revive.flags": JSON.stringify(["--agent", name, "--model", "m1"]),
    });
    assert.deepEqual(rec.flags, ["--model", "m1"]);
    assert.deepEqual(command(rec, "resume", { unattended: true }), ["grok", "--model", "m1", "--resume", ID]);
  }
});

test("Grok recognizes attached batch options and respects other option values", () => {
  for (const args of [
    ["-pfix it"], ["-p=fix it"], ["-cpfix it"], ["--single=fix it"],
    ["--print", "fix it"], ["--prompt-file=/p"], ["--prompt-json=[]"],
    ["--output-format=json", "fix it"], ["--resume", "--print", "fix it"], ["agent", "--help"],
  ]) {
    assert.equal(isOneShot("grok", ["grok", ...args]), true, JSON.stringify(args));
  }
  for (const args of [
    ["--", "--print"], ["--model=--single"], ["--rules", "--print"], ["-m", "-p"],
    ["-m=map"], ["-smap"], ["--resume", "--", "-pfix it"],
  ]) {
    assert.equal(isOneShot("grok", ["grok", ...args]), false, JSON.stringify(args));
  }
});

test("Grok's unattended resume only carries its strict sandbox profile", () => {
  for (const profile of ["off", "devbox", "project", "strict"]) {
    const rec = readRecord({
      "revive.agent": "grok", "revive.session": ID,
      "revive.flags": JSON.stringify(["--sandbox", profile]),
    });
    assert.deepEqual(command(rec), ["grok", "--sandbox", profile, "--resume", ID]);
    assert.deepEqual(command(rec, "resume", { unattended: true }),
      profile === "strict" ? ["grok", "--sandbox", "strict", "--resume", ID] : ["grok", "--resume", ID]);
  }
});

const OPENCODE_ID = "ses_d77f5f535ffefGFtR0SCfZQgVN";

test("OpenCode is known by its command line and its report, only as the program itself", () => {
  assert.equal(agentKey(null, ["opencode"]), "opencode");
  assert.equal(agentKey(null, ["/Users/me/.opencode/bin/opencode", "--auto"]), "opencode");
  assert.equal(agentKey("opencode"), "opencode");
  assert.equal(agentKey(null, ["vim", "opencode"]), null);
  assert.equal(agentKey(null, ["opencode-dev"]), null);
});

test("OpenCode keeps its private server and drops --auto unattended", () => {
  const flags = carriedFlags("opencode", ["opencode", "--standalone", "--auto"]);
  assert.deepEqual(flags, ["--standalone", "--auto"]);
  assert.deepEqual(command({ agent: "opencode", session: OPENCODE_ID, flags }, "resume", { unattended: true }),
    ["opencode", "--standalone", "--session", OPENCODE_ID]);
  assert.deepEqual(carriedFlags("opencode", ["opencode", "--", "--auto"]), []);
  assert.deepEqual(carriedFlags("opencode", ["opencode", "--prompt", "--auto"]), []);
  assert.deepEqual(
    carriedFlags("opencode", ["opencode", "--auto", "--session", "ses_old", "--continue", "fix it"]),
    ["--auto"],
  );
  assert.deepEqual(carriedFlags("opencode", ["opencode", "--server", "http://127.0.0.1:1", "--prompt", "hi"]), []);
  assert.deepEqual(attendedFlags("opencode", ["--auto"]), { kept: [], dropped: ["--auto"] });
  const rec = readRecord({
    "revive.agent": "opencode", "revive.session": OPENCODE_ID,
    "revive.flags": JSON.stringify(["--auto", "--session", "ses_other", "--server", "http://x"]),
  });
  assert.deepEqual(rec.flags, ["--auto"]);
});

test("OpenCode resumes with --session and has no fork on the command line", () => {
  const id = OPENCODE_ID;
  assert.deepEqual(command({ agent: "opencode", session: id, flags: ["--auto"] }), ["opencode", "--auto", "--session", id]);
  assert.deepEqual(command({ agent: "opencode", session: id, flags: ["--auto"] }, "resume", { unattended: true }), ["opencode", "--session", id]);
  assert.equal(command({ agent: "opencode", session: id, flags: [] }, "fork"), null);
  assert.equal(canFork("opencode"), false);
});

test("OpenCode's SessionEnd keeps crashes and forgets a clean exit", () => {
  assert.equal(endAction("opencode", "prompt_input_exit"), "forget");
  assert.equal(endAction("opencode", "other"), "keep");
  assert.equal(endAction("opencode", "clear"), "ignore");
  assert.equal(endAction("opencode", "resume"), "ignore");
});

test("OpenCode subcommands are one-shot, its interactive flags are not", () => {
  for (const argv of [
    ["opencode", "run", "fix it"],
    ["opencode", "--auto", "run", "fix it"],
    ["opencode", "session", "list"],
    ["opencode", "plugin", "list"],
    ["opencode", "debug", "paths"],
    ["opencode", "serve"],
    ["opencode", "api", "get", "/api/info"],
  ]) assert.equal(isOneShot("opencode", argv), true, argv.join(" "));
  for (const argv of [
    ["opencode"],
    ["opencode", "--auto"],
    ["opencode", "--session", OPENCODE_ID],
    ["opencode", "-s", "run"],
    ["opencode", "--continue"],
    ["opencode", "--prompt", "fix it"],
    ["opencode", "mini"],
  ]) assert.equal(isOneShot("opencode", argv), false, argv.join(" "));
});

test("session ids may contain underscores for OpenCode", () => {
  assert.equal(validId(OPENCODE_ID), true);
  assert.equal(validId("ses_"), true);
  assert.equal(validId("_ses"), false);
  assert.equal(validId("ses_x/y"), false);
  assert.equal(validId(""), false);
  assert.equal(validId(null), false);
});
