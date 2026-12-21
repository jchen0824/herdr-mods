import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, readlinkSync, existsSync, mkdirSync, chmodSync, symlinkSync, lstatSync, statSync, realpathSync, copyFileSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, relative, resolve } from "node:path";
import { withHooks, hasHooks, withShellBlock, shellBlock, withCursorHooks, hasCursorHooks, withCopilotHooks, hasCopilotHooks, withAgyHooks, hasAgyHooks, engineWord } from "../mods/revive/revive.mjs";
import { POSIX_HARNESS } from "./helpers/platform.js";

const ENGINE = resolve("mods/revive/revive.mjs");
const theirs = { type: "command", command: "~/bin/notify.sh" };
// The test runner's own pi folder must not be installed into.
delete process.env.PI_CODING_AGENT_DIR;
// Install and doctor count the running sessions Revive doesn't remember,
// through hc: never the real one, whose core may hold this machine's
// terminals. This one knows no terminals. /bin/sh: some tests run with a PATH
// that has no node.
const FAKE_HC = join(mkdtempSync(join(tmpdir(), "revive-hc-")), "hc");
writeFileSync(FAKE_HC, `#!/bin/sh\ncase "$1" in ls) echo '{"terminals":[]}' ;; *) exit 1 ;; esac\n`);
chmodSync(FAKE_HC, 0o755);
process.env.REVIVE_HC = FAKE_HC;
// Nor the real muse: an empty REVIVE_MUSE means no Muse. The Muse tests below bring their own.
process.env.REVIVE_MUSE = "";
delete process.env.HC_TERMINAL_SOCKET;

test("hooks are added beside the person's own, once", () => {
  const before = { model: "opus", hooks: { SessionStart: [{ hooks: [theirs] }], Stop: [{ hooks: [theirs] }] } };
  const once = withHooks(before);
  const twice = withHooks(once);
  assert.deepEqual(twice, once, "installing again changes nothing");
  assert.ok(hasHooks(once));
  assert.equal(once.model, "opus");
  assert.deepEqual(once.hooks.Stop, before.hooks.Stop);
  assert.deepEqual(once.hooks.SessionStart[0], { hooks: [theirs] });
  assert.equal(once.hooks.SessionStart.length, 2);
  assert.equal(once.hooks.SessionEnd.length, 1);
  assert.deepEqual(before.hooks.SessionStart, [{ hooks: [theirs] }], "the input is not changed");
});

test("removing takes out only Revive's hooks", () => {
  const before = { hooks: { SessionStart: [{ hooks: [theirs] }] } };
  assert.deepEqual(withHooks(withHooks(before), { remove: true }), before);
  assert.deepEqual(withHooks(withHooks({}), { remove: true }), {});
  assert.ok(!hasHooks({}));
});

test("Codex groups carry an empty matcher", () => {
  const codex = withHooks({}, { matcher: true });
  assert.equal(codex.hooks.SessionStart[0].matcher, "");
});

test("hooks already in place stay where another tool put them", () => {
  // Another tool appended its group after Revive's: installing again must not
  // move Revive's back to the end.
  const installed = withHooks({});
  installed.hooks.SessionStart.push({ hooks: [theirs] });
  assert.deepEqual(withHooks(installed), installed);
});

test("an outdated Revive hook is replaced", () => {
  const old = withHooks({});
  old.hooks.SessionEnd[0].hooks[0].timeout = 30;
  assert.equal(withHooks(old).hooks.SessionEnd[0].hooks[0].timeout, 10);
  assert.equal(withHooks(old).hooks.SessionEnd.length, 1);
});

test("Codex's SessionEnd hook gets the 3 second timeout Codex allows", () => {
  const codex = withHooks({}, { matcher: true, timeouts: { SessionEnd: 3 } });
  assert.equal(codex.hooks.SessionEnd[0].hooks[0].timeout, 3);
  assert.equal(codex.hooks.SessionStart[0].hooks[0].timeout, 10);
});

test("the shell block is added once and removed whole", () => {
  const rc = "export PATH=$HOME/bin:$PATH\nalias ll='ls -l'\n";
  const once = withShellBlock(rc);
  assert.equal(withShellBlock(once), once);
  assert.ok(once.startsWith(rc));
  assert.equal(withShellBlock(once, { remove: true }).trim(), rc.trim());
  assert.equal(withShellBlock("", { remove: true }).trim(), "");
});

for (const sh of ["sh", "bash", "zsh"]) {
  test(`the shell block is valid ${sh}`, (t) => {
    try { execFileSync("sh", ["-c", `command -v ${sh}`]); } catch { t.skip(`${sh} not installed`); return; }
    execFileSync(sh, ["-n", "-c", shellBlock("/a path/with 'quotes'/revive.mjs")]);
  });
}

test("outside herdr the block does nothing", POSIX_HARNESS, () => {
  const out = execFileSync("sh", ["-c", `${shellBlock(ENGINE)}\necho ok`], { encoding: "utf8", env: { ...process.env, HC_TERMINAL_ID: "" } });
  assert.equal(out, "ok\n");
});

test("install and uninstall touch only what they own, with backups", POSIX_HARNESS, () => {
  const home = mkdtempSync(join(tmpdir(), "revive-home-"));
  mkdirSync(join(home, ".claude"));
  mkdirSync(join(home, ".codex"));
  const settings = join(home, ".claude", "settings.json");
  writeFileSync(settings, JSON.stringify({ theme: "dark", hooks: { Stop: [{ hooks: [theirs] }] } }));
  writeFileSync(join(home, ".zshrc"), "alias g=git\n");
  const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/zsh", CLAUDE_CONFIG_DIR: "", CODEX_HOME: "", ZDOTDIR: "" };
  delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME; delete env.ZDOTDIR;
  const run = (...args) => execFileSync("node", [ENGINE, ...args], { encoding: "utf8", env });

  run("install");
  const doctor = JSON.parse(run("doctor"));
  assert.equal(doctor.claude, true);
  assert.equal(doctor.codex, true);
  assert.equal(doctor.shell.zsh, true);
  assert.equal(JSON.parse(readFileSync(settings, "utf8")).theme, "dark");
  assert.ok(existsSync(`${settings}.revive-backup`));
  assert.match(run("install"), /Nothing to change/);
  assert.equal(JSON.parse(readFileSync(join(home, ".codex", "hooks.json"), "utf8")).hooks.SessionEnd[0].hooks[0].timeout, 3);

  // Another tool rewrites the files with sorted keys: the hooks are still
  // there, so install leaves them alone and says so.
  const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  for (const file of [settings, join(home, ".codex", "hooks.json")]) {
    writeFileSync(file, JSON.stringify(sorted(JSON.parse(readFileSync(file, "utf8")))));
  }
  const reformatted = readFileSync(settings, "utf8");
  assert.match(run("install"), /Nothing to change/);
  assert.equal(readFileSync(settings, "utf8"), reformatted);

  run("uninstall");
  assert.deepEqual(JSON.parse(readFileSync(settings, "utf8")), { theme: "dark", hooks: { Stop: [{ hooks: [theirs] }] } });
  assert.equal(readFileSync(join(home, ".zshrc"), "utf8").trim(), "alias g=git");
  const after = JSON.parse(run("doctor"));
  assert.equal(after.claude, false);
  assert.equal(after.shell.zsh, false);
  // The backup is still the person's original, not the installed version.
  assert.deepEqual(JSON.parse(readFileSync(`${settings}.revive-backup`, "utf8")), { theme: "dark", hooks: { Stop: [{ hooks: [theirs] }] } });
  assert.equal(readFileSync(join(home, ".zshrc.revive-backup"), "utf8"), "alias g=git\n");
});

// macOS unless a test says otherwise: where bash's block goes depends on it.
const bareHome = (platform = "darwin") => {
  const home = mkdtempSync(join(tmpdir(), "revive-home-"));
  const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/bash", REVIVE_PLATFORM: platform };
  delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME; delete env.ZDOTDIR; delete env.XDG_CONFIG_HOME;
  return { home, run: (...args) => execFileSync("node", [ENGINE, ...args], { encoding: "utf8", env }) };
};

test("uninstall creates nothing that wasn't there", () => {
  const { home, run } = bareHome();
  assert.match(run("uninstall"), /Nothing to change/);
  assert.ok(!existsSync(join(home, ".claude")));
  assert.ok(!existsSync(join(home, ".bash_profile")));
});

test("without Claude Code, install leaves ~/.claude alone and doctor doesn't ask for its hooks", () => {
  const { home, run } = bareHome();
  run("install", "--no-shell");
  assert.ok(!existsSync(join(home, ".claude")));
  assert.equal(JSON.parse(run("doctor")).claude, null);
});

test("bash gets the block in the file a login shell reads (macOS)", POSIX_HARNESS, () => {
  const only = bareHome();
  writeFileSync(join(only.home, ".profile"), "export A=1\n");
  only.run("install", "--bash", "--no-codex");
  assert.ok(readFileSync(join(only.home, ".profile"), "utf8").includes("herdr-revive"));
  assert.ok(!existsSync(join(only.home, ".bash_profile")), "a new .bash_profile would hide .profile");
  assert.equal(JSON.parse(only.run("doctor")).shell.bash, true);

  const none = bareHome();
  none.run("install", "--bash", "--no-codex");
  assert.ok(readFileSync(join(none.home, ".bash_profile"), "utf8").includes("herdr-revive"));
  assert.ok(!existsSync(join(none.home, ".bashrc")));
  none.run("uninstall");
  assert.ok(!readFileSync(join(none.home, ".bash_profile"), "utf8").includes("herdr-revive"));
});

test("on Linux bash gets the block in .bashrc: herdr-core starts bash without -l", POSIX_HARNESS, () => {
  const linux = bareHome("linux");
  writeFileSync(join(linux.home, ".profile"), "export A=1\n");
  writeFileSync(join(linux.home, ".bashrc"), "case $- in *i*) ;; *) return;; esac\nPATH=$HOME/bin:$PATH\n");
  linux.run("install", "--bash", "--no-codex");
  const rc = readFileSync(join(linux.home, ".bashrc"), "utf8");
  assert.ok(rc.startsWith("case $- in *i*) ;; *) return;; esac\nPATH=$HOME/bin:$PATH\n"), "the person's lines stay first, as they were");
  assert.ok(rc.includes("herdr-revive"));
  assert.equal(readFileSync(join(linux.home, ".profile"), "utf8"), "export A=1\n", "the login file is left alone");
  assert.ok(!existsSync(join(linux.home, ".bash_profile")));
  assert.equal(JSON.parse(linux.run("doctor")).shell.bash, true);
  linux.run("uninstall");
  assert.ok(!readFileSync(join(linux.home, ".bashrc"), "utf8").includes("herdr-revive"));
});

test("on Linux an older block in a bash login file moves to .bashrc", POSIX_HARNESS, () => {
  const linux = bareHome("linux");
  // What 0.4.0 left: the block in the login file.
  writeFileSync(join(linux.home, ".profile"), `export A=1\n${shellBlock(ENGINE)}\n`);
  const out = linux.run("install", "--bash", "--no-codex");
  assert.ok(readFileSync(join(linux.home, ".bashrc"), "utf8").includes("herdr-revive"));
  assert.equal(readFileSync(join(linux.home, ".profile"), "utf8"), "export A=1\n", "the old block is gone, the person's lines stay");
  assert.match(out, /\.profile/);
});

test("Claude Code's hook names the engine under $HOME, so a copied settings file works on another machine", POSIX_HARNESS, () => {
  assert.equal(engineWord("/home/me/.config/herdr-app/mods/revive/revive.mjs", "/home/me", false), '"$HOME/.config/herdr-app/mods/revive/revive.mjs"');
  assert.equal(engineWord("/Users/me/my mods/revive.mjs", "/Users/me", false), '"$HOME/my mods/revive.mjs"');
  // Outside home, or with characters a double-quoted word would expand, it is the quoted path.
  assert.equal(engineWord("/opt/revive/revive.mjs", "/home/me", false), "/opt/revive/revive.mjs");
  assert.equal(engineWord("/home/me/$x/revive.mjs", "/home/me", false), "'/home/me/$x/revive.mjs'");
  assert.equal(engineWord("/home/mex/revive.mjs", "/home/me", false), "/home/mex/revive.mjs");
  // The command a shell runs from it is the engine itself.
  const word = engineWord(ENGINE, resolve(".."));
  const out = execFileSync("sh", ["-c", `printf %s ${word}`], { encoding: "utf8", env: { ...process.env, HOME: resolve("..") } });
  assert.equal(out, ENGINE);
});

test("REVIVE_DEBUG=1 says why a shell didn't resume", POSIX_HARNESS, () => {
  const bin = mkdtempSync(join(tmpdir(), "revive-bin-"));
  writeFileSync(join(bin, "hc"), "#!/bin/sh\necho '{\"labels\":{}}'\n");
  chmodSync(join(bin, "hc"), 0o755);
  const env = { ...process.env, HC_TERMINAL_ID: "t1", PATH: `${bin}:${process.env.PATH}` };
  const quiet = execFileSync("sh", ["-c", shellBlock(ENGINE)], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.equal(quiet, "");
  const r = execFileSync("sh", ["-c", `{\n${shellBlock(ENGINE)}\n} 2>&1`], { env: { ...env, REVIVE_DEBUG: "1" }, encoding: "utf8" });
  assert.match(r, /revive: nothing remembered on t1/);
});

/**
 * A fake hc that answers `get` with a remembered session and the given pid
 * (`SELF`: the pid the asking shell exports as $SELF), and a fake node that records that
 * the engine was started.
 */
function fakeTools(pid) {
  const bin = mkdtempSync(join(tmpdir(), "revive-bin-"));
  const answer = (p) => `{"labels":{"revive.session":"x"},"name":null,"parent":null,"pid":${p},"reason":null}`;
  writeFileSync(join(bin, "fakehc"), pid === "SELF"
    ? `#!/bin/sh\necho '${answer("'\"$SELF\"'")}'\n`
    : `#!/bin/sh\necho '${answer(pid)}'\n`);
  writeFileSync(join(bin, "node"), `#!/bin/sh\necho started >> "${bin}/node.log"\n`);
  chmodSync(join(bin, "fakehc"), 0o755);
  chmodSync(join(bin, "node"), 0o755);
  const env = { ...process.env, HC_TERMINAL_ID: "t1", REVIVE_HC: join(bin, "fakehc"), PATH: `${bin}:${process.env.PATH}` };
  return { env, started: () => existsSync(join(bin, "node.log")) };
}

test("the shell block honors REVIVE_HC and doesn't start node in a shell started from one that ran it", POSIX_HARNESS, () => {
  // `hc` is not on PATH here: only REVIVE_HC can answer.
  const own = fakeTools("SELF");
  // The test's shell tells the fake hc its pid, which is what the real one reports.
  execFileSync("sh", ["-c", `SELF=$$; export SELF\n${shellBlock(ENGINE)}`], { env: own.env });
  assert.ok(own.started(), "the terminal's own shell asks the engine");

  // A shell whose pid isn't the terminal's (a wrapper's child): the engine decides.
  const child = fakeTools(1);
  execFileSync("sh", ["-c", shellBlock(ENGINE)], { env: child.env });
  assert.ok(child.started(), "a shell under a wrapper asks the engine");

  // The test process stands for the shell that ran the block and exported its pid.
  const nested = fakeTools(1);
  const out = execFileSync("sh", ["-c", `{\n${shellBlock(ENGINE)}\n} 2>&1`], { env: { ...nested.env, REVIVE_SHELL: String(process.pid), REVIVE_DEBUG: "1" }, encoding: "utf8" });
  assert.ok(!nested.started(), "a shell started by hand inside the terminal's doesn't start node");
  assert.match(out, /a shell started inside the terminal's own shell/);
});

test("the shell block exports its pid for the shells started from it", POSIX_HARNESS, () => {
  const { env } = fakeTools(1);
  const out = execFileSync("sh", ["-c", `${shellBlock(ENGINE)}\nprintf '%s %s' "$REVIVE_SHELL" $$`], { env, encoding: "utf8" });
  const [marker, pid] = out.split(" ");
  assert.equal(marker, pid);
});

test("install writes through a symlinked file and keeps its permissions", POSIX_HARNESS, () => {
  const home = mkdtempSync(join(tmpdir(), "revive-home-"));
  const repo = join(home, "dotfiles");
  mkdirSync(repo);
  mkdirSync(join(home, ".claude"));
  writeFileSync(join(repo, "zshrc"), "alias g=git\n", { mode: 0o600 });
  chmodSync(join(repo, "zshrc"), 0o600);
  symlinkSync(join(repo, "zshrc"), join(home, ".zshrc"));
  writeFileSync(join(home, ".claude", "settings.json"), "{}\n");
  chmodSync(join(home, ".claude", "settings.json"), 0o600);
  const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/zsh", ZDOTDIR: home };
  delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME;
  execFileSync("node", [ENGINE, "install", "--no-codex"], { env });

  assert.ok(lstatSync(join(home, ".zshrc")).isSymbolicLink(), "the link is still a link");
  assert.ok(readFileSync(join(repo, "zshrc"), "utf8").includes("herdr-revive"), "the block is in the linked file");
  assert.equal(statSync(join(repo, "zshrc")).mode & 0o777, 0o600);
  assert.equal(statSync(join(home, ".claude", "settings.json")).mode & 0o777, 0o600);
  assert.equal(readFileSync(join(home, ".zshrc.revive-backup"), "utf8"), "alias g=git\n");
});

test("zsh's rc file is found through ZDOTDIR set in .zshenv", (t) => {
  try { execFileSync("sh", ["-c", "command -v zsh"]); } catch { t.skip("zsh not installed"); return; }
  const home = mkdtempSync(join(tmpdir(), "revive-home-"));
  mkdirSync(join(home, ".config", "zsh"), { recursive: true });
  writeFileSync(join(home, ".zshenv"), 'export ZDOTDIR="$HOME/.config/zsh"\n');
  const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/zsh" };
  delete env.ZDOTDIR; delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME;
  execFileSync("node", [ENGINE, "install", "--no-codex"], { env });
  assert.ok(readFileSync(join(home, ".config", "zsh", ".zshrc"), "utf8").includes("herdr-revive"));
  assert.ok(!existsSync(join(home, ".zshrc")));
  assert.equal(JSON.parse(execFileSync("node", [ENGINE, "doctor"], { env, encoding: "utf8" })).shell.zsh, true);
});

test("a settings file that isn't JSON is left alone", POSIX_HARNESS, () => {
  const home = mkdtempSync(join(tmpdir(), "revive-home-"));
  mkdirSync(join(home, ".claude"));
  writeFileSync(join(home, ".claude", "settings.json"), "{ not json");
  const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/zsh" };
  delete env.CLAUDE_CONFIG_DIR; delete env.ZDOTDIR;
  const out = execFileSync("node", [ENGINE, "install", "--no-shell"], { env, encoding: "utf8" });
  assert.match(out, /Skipped Claude Code: ~\/\.claude\/settings\.json is not valid JSON/);
  assert.equal(readFileSync(join(home, ".claude", "settings.json"), "utf8"), "{ not json");
});

test("hooks without a herdr terminal do nothing and never fail", () => {
  const env = { ...process.env, HC_TERMINAL_ID: "" };
  const out = execFileSync("node", [ENGINE, "hook"], { input: JSON.stringify({ hook_event_name: "SessionStart", session_id: "x" }), env, encoding: "utf8" });
  assert.equal(out, "");
  execFileSync("node", [ENGINE, "hook"], { input: "garbage", env: { ...env, HC_TERMINAL_ID: "t999", REVIVE_HC: "/nonexistent/hc" } });
});

test("pi's extension is linked where pi loads it, and only that link is taken out", POSIX_HARNESS, () => {
  const { home, run } = bareHome();
  const link = join(home, ".pi", "agent", "extensions", "herdr-revive.ts");
  assert.equal(JSON.parse(run("doctor")).pi, null, "no pi, nothing to say");
  mkdirSync(join(home, ".pi", "agent"), { recursive: true });
  assert.match(run("install", "--no-shell", "--no-codex"), /herdr-revive\.ts[\s\S]*next time it starts/);
  assert.equal(realpathSync(link), realpathSync("mods/revive/pi/revive.ts"));
  assert.equal(JSON.parse(run("doctor")).pi, true);
  assert.match(run("install", "--no-shell", "--no-codex"), /Nothing to change/);
  run("uninstall", "--no-shell");
  assert.ok(!existsSync(link));
  assert.equal(JSON.parse(run("doctor")).pi, false);
});

test("omp's extension is linked into ~/.omp/agent/extensions, and only that link is taken out", POSIX_HARNESS, () => {
  const { home, run } = bareHome();
  const link = join(home, ".omp", "agent", "extensions", "herdr-revive.ts");
  assert.equal(JSON.parse(run("doctor")).omp, null, "no omp, nothing to say");
  mkdirSync(join(home, ".omp", "agent"), { recursive: true });
  assert.match(run("install", "--no-shell", "--no-codex"), /herdr-revive\.ts[\s\S]*omp loads the extension/);
  assert.equal(realpathSync(link), realpathSync("mods/revive/omp/revive.ts"));
  assert.ok(!existsSync(join(home, ".pi")), "pi's folder is not made for omp");
  assert.equal(JSON.parse(run("doctor")).omp, true);
  assert.match(run("install", "--no-shell", "--no-codex"), /Nothing to change/);
  run("uninstall", "--no-shell");
  assert.ok(!existsSync(link));
  assert.equal(JSON.parse(run("doctor")).omp, false);
  // --no-omp skips it.
  run("install", "--no-shell", "--no-codex", "--no-omp");
  assert.ok(!existsSync(link));
});

for (const key of ["pi", "omp"]) {
  for (const relativeLink of [false, true]) {
    test(`${key}'s dangling ${relativeLink ? "relative" : "absolute"} extension link is preserved with recovery instructions`, POSIX_HARNESS, () => {
      const { home, run } = bareHome();
      const dir = join(home, `.${key}`, "agent", "extensions");
      mkdirSync(dir, { recursive: true });
      const link = join(dir, "herdr-revive.ts");
      // Even a destination shaped like an old Revive checkout isn't ownership
      // evidence once its contents are gone. Unrelated links must survive too.
      const missing = relativeLink ? join(home, "another tool", "extension.ts") : join(home, "old checkout", "mods", "revive", key, "revive.ts");
      const destination = relativeLink ? relative(dir, missing) : missing;
      symlinkSync(destination, link);
      const before = lstatSync(link);
      const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/bash", REVIVE_PLATFORM: "darwin" };
      delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME; delete env.ZDOTDIR;
      const r = spawnSync(process.execPath, [ENGINE, "install", "--bash", "--no-codex"], { encoding: "utf8", env });
      assert.equal(r.status, 0);
      assert.ok(r.stderr.includes(`${link} is a dangling symlink to ${JSON.stringify(destination)}`));
      assert.match(r.stderr, /can't verify that it owns this .* extension link and won't replace it/);
      assert.match(r.stderr, /Check its destination; if it is a stale Revive link, remove only this symlink and run revive\.mjs install again/);
      assert.equal(readlinkSync(link), destination);
      assert.equal(lstatSync(link).ino, before.ino, "the link wasn't replaced");
      assert.ok(!existsSync(missing), "the destination wasn't created");
      assert.ok(readFileSync(join(home, ".bash_profile"), "utf8").includes("herdr-revive"), "the rest is still installed");
      assert.equal(JSON.parse(run("doctor"))[key], false);
      // Following the diagnostic, after checking ownership, unblocks install.
      unlinkSync(link);
      assert.equal(lstatSync(link, { throwIfNoEntry: false }), undefined);
      assert.match(run("install", "--no-shell", "--no-codex"), /herdr-revive\.ts/);
      assert.equal(realpathSync(link), realpathSync(`mods/revive/${key}/revive.ts`));
      assert.equal(JSON.parse(run("doctor"))[key], true);
    });
  }
}

test("OpenCode's TUI plugin is linked into cli.json, and only Revive's entry is taken out", POSIX_HARNESS, () => {
  const { home, run } = bareHome();
  const dir = join(home, ".config", "opencode");
  mkdirSync(dir, { recursive: true });
  const cli = join(dir, "cli.json");
  const opencode = join(dir, "opencode.json");
  writeFileSync(cli, JSON.stringify({
    $schema: "https://opencode.ai/v2/cli.json",
    theme: { name: "opencode" },
    plugins: ["./herdr-opencode", "@scope/other"],
  }, null, 2) + "\n");
  writeFileSync(opencode, '{"plugin":["./server-plugin"]}\n');
  const link = join(dir, "revive-opencode", "tui.js");
  assert.equal(JSON.parse(run("doctor")).opencode, false, "OpenCode exists, the plugin isn't installed");
  assert.match(run("install", "--no-shell", "--no-codex"), /revive-opencode\/tui\.js[\s\S]*OpenCode loads the plugin the next time it starts/);
  assert.equal(realpathSync(link), realpathSync("mods/revive/opencode/tui.js"));
  const got = JSON.parse(readFileSync(cli, "utf8"));
  assert.deepEqual(got.plugins, ["./herdr-opencode", "@scope/other", "./revive-opencode"]);
  assert.equal(got.theme.name, "opencode");
  assert.equal(got.$schema, "https://opencode.ai/v2/cli.json", "other cli settings stay");
  assert.equal(readFileSync(opencode, "utf8"), '{"plugin":["./server-plugin"]}\n', "server plugin config is untouched");
  assert.equal(JSON.parse(run("doctor")).opencode, true);
  assert.match(run("install", "--no-shell", "--no-codex"), /Nothing to change/);
  run("uninstall", "--no-shell");
  assert.ok(!existsSync(link));
  assert.deepEqual(JSON.parse(readFileSync(cli, "utf8")).plugins, ["./herdr-opencode", "@scope/other"]);
  assert.equal(JSON.parse(run("doctor")).opencode, false);
  // --no-opencode skips it.
  run("install", "--no-shell", "--no-codex", "--no-opencode");
  assert.ok(!existsSync(link));
  assert.deepEqual(JSON.parse(readFileSync(cli, "utf8")).plugins, ["./herdr-opencode", "@scope/other"]);
});

test("OpenCode's cli.json is created when its folder exists and has none", POSIX_HARNESS, () => {
  const { home, run } = bareHome();
  const dir = join(home, ".config", "opencode");
  mkdirSync(dir, { recursive: true });
  run("install", "--no-shell", "--no-codex", "--no-opencode");
  assert.ok(!existsSync(join(dir, "cli.json")), "--no-opencode leaves the folder alone");
  run("install", "--no-shell", "--no-codex");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "cli.json"), "utf8")).plugins, ["./revive-opencode"]);
  assert.equal(JSON.parse(run("doctor")).opencode, true);
  run("uninstall", "--no-shell");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "cli.json"), "utf8")).plugins, []);
  assert.equal(JSON.parse(run("doctor")).opencode, false);
});

test("OpenCode's cli.json that isn't JSON is left alone", POSIX_HARNESS, () => {
  const { home, run } = bareHome();
  const dir = join(home, ".config", "opencode");
  mkdirSync(dir, { recursive: true });
  const cli = join(dir, "cli.json");
  writeFileSync(cli, "{ not json");
  const out = run("install", "--no-shell", "--no-codex");
  assert.match(out, /Skipped OpenCode: ~\/\.config\/opencode\/cli\.json is not valid JSON/);
  assert.equal(readFileSync(cli, "utf8"), "{ not json");
  assert.ok(!existsSync(join(dir, "revive-opencode")));
  assert.equal(JSON.parse(run("doctor")).opencode, false);
});

test("without OpenCode, install leaves ~/.config/opencode alone and doctor says nothing", () => {
  const { home, run } = bareHome();
  assert.equal(JSON.parse(run("doctor")).opencode, null);
  run("install", "--no-shell", "--no-codex");
  assert.ok(!existsSync(join(home, ".config", "opencode")));
});

test("an OpenCode plugin file placed by something else is left alone", POSIX_HARNESS, () => {
  const { home, run } = bareHome();
  const dir = join(home, ".config", "opencode");
  mkdirSync(join(dir, "revive-opencode"), { recursive: true });
  const cli = join(dir, "cli.json");
  writeFileSync(cli, JSON.stringify({ plugins: ["./herdr-opencode"] }) + "\n");
  const plugin = join(dir, "revive-opencode", "tui.js");
  writeFileSync(plugin, "// mine\n");
  const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/bash", REVIVE_PLATFORM: "darwin" };
  delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME; delete env.ZDOTDIR; delete env.XDG_CONFIG_HOME;
  const r = spawnSync(process.execPath, [ENGINE, "install", "--bash", "--no-codex"], { encoding: "utf8", env });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /not Revive's OpenCode plugin; Revive won't replace it/);
  assert.equal(readFileSync(plugin, "utf8"), "// mine\n");
  assert.deepEqual(JSON.parse(readFileSync(cli, "utf8")).plugins, ["./herdr-opencode"], "no entry for a file Revive didn't make");
  const original = JSON.stringify({ plugins: ["./herdr-opencode", "./revive-opencode"] });
  writeFileSync(cli, original);
  run("uninstall", "--no-shell");
  assert.equal(readFileSync(cli, "utf8"), original);
  assert.equal(readFileSync(plugin, "utf8"), "// mine\n");
  assert.equal(JSON.parse(run("doctor")).opencode, false);
});

test("a pi extension placed by something else is left alone", POSIX_HARNESS, () => {
  const { home, run } = bareHome();
  const dir = join(home, ".pi", "agent", "extensions");
  mkdirSync(dir, { recursive: true });
  // A package manager's read-only copy (a Nix store path), linked in.
  const store = join(home, "store-revive.ts");
  copyFileSync("mods/revive/pi/revive.ts", store);
  chmodSync(store, 0o444);
  symlinkSync(store, join(dir, "herdr-revive.ts"));
  assert.doesNotMatch(run("install", "--no-shell", "--no-codex"), /herdr-revive\.ts/);
  assert.equal(JSON.parse(run("doctor")).pi, true);
  run("uninstall", "--no-shell");
  assert.ok(lstatSync(join(dir, "herdr-revive.ts")).isSymbolicLink(), "uninstall keeps a link it didn't make");
  // Another file by that name is not Revive's to replace.
  const other = bareHome();
  mkdirSync(join(other.home, ".pi", "agent", "extensions"), { recursive: true });
  writeFileSync(join(other.home, ".pi", "agent", "extensions", "herdr-revive.ts"), "export default () => {};\n");
  const r = spawnSync("node", [ENGINE, "install", "--bash", "--no-codex"], { encoding: "utf8", env: { ...process.env, HOME: other.home, USERPROFILE: other.home, SHELL: "/bin/bash", CLAUDE_CONFIG_DIR: "", CODEX_HOME: "", ZDOTDIR: "", REVIVE_PLATFORM: "darwin" } });
  assert.equal(r.status, 0);
  assert.match(r.stderr, /not Revive's pi extension/);
  assert.ok(readFileSync(join(other.home, ".bash_profile"), "utf8").includes("herdr-revive"), "the rest is still installed");
  assert.equal(readFileSync(join(other.home, ".pi", "agent", "extensions", "herdr-revive.ts"), "utf8"), "export default () => {};\n");
});

// ── Factory Droid and Cursor ────────────────────────────────────────────────

// A fake executable named `name` in `dir`.
const fakeCli = (dir, name) => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), "#!/bin/sh\n");
  chmodSync(join(dir, name), 0o755);
};

// A temporary home. `factory` and `cursor` make the agents' folders; `droid`
// and `cursorAgent` put their CLIs on a PATH that has nothing else of the
// machine's, so a real droid or cursor-agent can't leak in.
const agentsHome = ({ factory = true, cursor = true, droid = factory, cursorAgent = cursor, copilot = false, copilotCli = copilot, agy = false } = {}) => {
  const home = mkdtempSync(join(tmpdir(), "revive-home-"));
  const bin = join(home, "bin");
  mkdirSync(join(home, ".claude"));
  mkdirSync(bin);
  if (factory) mkdirSync(join(home, ".factory"));
  if (cursor) mkdirSync(join(home, ".cursor"));
  if (droid) fakeCli(bin, "droid");
  if (cursorAgent) fakeCli(bin, "cursor-agent");
  if (copilot) mkdirSync(join(home, ".copilot"));
  if (copilotCli) fakeCli(bin, "copilot");
  if (agy) fakeCli(bin, "agy");
  const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/zsh", ZDOTDIR: home, PATH: [bin, "/usr/bin", "/bin"].join(delimiter) };
  delete env.CLAUDE_CONFIG_DIR; delete env.CODEX_HOME; delete env.COPILOT_HOME;
  const run = (...args) => execFileSync(process.execPath, [ENGINE, ...args], { encoding: "utf8", env });
  const json = (...p) => JSON.parse(readFileSync(join(home, ...p), "utf8"));
  return { home, bin, run, json };
};

test("Cursor hooks are added beside the person's own, once, and removed whole", () => {
  const before = { version: 1, hooks: { sessionStart: [{ command: "./mine.sh" }], afterFileEdit: [{ command: "fmt" }] } };
  const once = withCursorHooks(before);
  assert.deepEqual(withCursorHooks(once), once, "installing again changes nothing");
  assert.ok(hasCursorHooks(once));
  assert.deepEqual(once.hooks.sessionStart[0], { command: "./mine.sh" });
  assert.equal(once.hooks.sessionStart.length, 2);
  assert.match(once.hooks.sessionEnd[0].command, /revive\.mjs.* hook --agent cursor$/);
  assert.deepEqual(once.hooks.afterFileEdit, before.hooks.afterFileEdit);
  assert.deepEqual(withCursorHooks(once, { remove: true }), before);
  assert.deepEqual(withCursorHooks(withCursorHooks({}), { remove: true }), { version: 1 });
  assert.equal(withCursorHooks({}).version, 1, "a new file gets the version Cursor requires");
  assert.ok(!hasCursorHooks({}));
});

test("droid's hooks go into ~/.factory/settings.json when there is no hooks.json", () => {
  const { home, run, json } = agentsHome({ cursor: false });
  const settings = join(home, ".factory", "settings.json");
  writeFileSync(settings, JSON.stringify({ model: "x", hooks: { Stop: [{ hooks: [theirs] }] } }));
  run("install", "--no-shell");
  const got = json(".factory", "settings.json");
  assert.equal(got.model, "x");
  assert.deepEqual(got.hooks.Stop, [{ hooks: [theirs] }]);
  assert.match(got.hooks.SessionStart[0].hooks[0].command, /hook --agent droid$/);
  assert.match(got.hooks.SessionEnd[0].hooks[0].command, /hook --agent droid$/);
  assert.ok(!existsSync(join(home, ".factory", "hooks.json")), "no hooks.json created: it would hide settings.json's hooks");
  assert.ok(!existsSync(join(home, ".cursor")), "no Cursor folder created");
  const doctor = JSON.parse(run("doctor"));
  assert.equal(doctor.droid, true);
  assert.equal(doctor.cursor, null);
  assert.match(run("install", "--no-shell"), /Nothing to change/);
  run("uninstall");
  assert.deepEqual(json(".factory", "settings.json"), { model: "x", hooks: { Stop: [{ hooks: [theirs] }] } });
  assert.equal(JSON.parse(run("doctor")).droid, false);
});

test("droid's hooks go into ~/.factory/hooks.json when it exists, keyed by event", () => {
  const { home, run, json } = agentsHome({ cursor: false });
  writeFileSync(join(home, ".factory", "hooks.json"), JSON.stringify({ PreToolUse: [{ matcher: "Execute", hooks: [theirs] }] }));
  writeFileSync(join(home, ".factory", "settings.json"), JSON.stringify({ model: "x" }));
  run("install", "--no-shell");
  const hooks = json(".factory", "hooks.json");
  assert.deepEqual(hooks.PreToolUse, [{ matcher: "Execute", hooks: [theirs] }]);
  assert.equal(hooks.hooks, undefined, "no wrapper in a standalone hooks.json");
  assert.match(hooks.SessionStart[0].hooks[0].command, /hook --agent droid$/);
  assert.deepEqual(json(".factory", "settings.json"), { model: "x" }, "settings.json untouched");
  assert.equal(JSON.parse(run("doctor")).droid, true);
  run("uninstall");
  assert.deepEqual(json(".factory", "hooks.json"), { PreToolUse: [{ matcher: "Execute", hooks: [theirs] }] });
});

test("Cursor's hooks go into ~/.cursor/hooks.json, and out again", () => {
  const { home, run, json } = agentsHome({ factory: false });
  run("install", "--no-shell");
  const got = json(".cursor", "hooks.json");
  assert.equal(got.version, 1);
  assert.match(got.hooks.sessionStart[0].command, /hook --agent cursor$/);
  assert.match(got.hooks.sessionEnd[0].command, /hook --agent cursor$/);
  assert.ok(!existsSync(join(home, ".factory")));
  assert.equal(JSON.parse(run("doctor")).cursor, true);
  assert.match(run("install", "--no-shell"), /Nothing to change/);
  run("uninstall");
  assert.deepEqual(json(".cursor", "hooks.json"), { version: 1 });
  assert.equal(JSON.parse(run("doctor")).cursor, false);
});

test("--no-droid and --no-cursor leave those agents alone", () => {
  const { home, run } = agentsHome();
  run("install", "--no-shell", "--no-droid", "--no-cursor");
  assert.ok(!existsSync(join(home, ".factory", "settings.json")));
  assert.ok(!existsSync(join(home, ".cursor", "hooks.json")));
});

test("uninstall creates no droid or Cursor file that wasn't there", () => {
  const { home, run } = agentsHome();
  run("uninstall");
  assert.ok(!existsSync(join(home, ".factory", "settings.json")));
  assert.ok(!existsSync(join(home, ".factory", "hooks.json")));
  assert.ok(!existsSync(join(home, ".cursor", "hooks.json")));
});

test("droid's hooks move to hooks.json once the person makes one", () => {
  const { home, run, json } = agentsHome({ cursor: false });
  run("install", "--no-shell");
  assert.ok(hasHooks(json(".factory", "settings.json")));
  writeFileSync(join(home, ".factory", "hooks.json"), "{}\n");
  run("install", "--no-shell");
  assert.ok(!hasHooks(json(".factory", "settings.json")), "taken out where droid no longer reads them");
  assert.match(json(".factory", "hooks.json").SessionStart[0].hooks[0].command, /hook --agent droid$/);
});

test("uninstall leaves a settings file without Revive in it untouched, formatting and all", () => {
  const { home, run } = agentsHome();
  const text = '{"theme":"dark"}';
  writeFileSync(join(home, ".claude", "settings.json"), text);
  writeFileSync(join(home, ".cursor", "hooks.json"), text);
  run("uninstall");
  assert.equal(readFileSync(join(home, ".claude", "settings.json"), "utf8"), text);
  assert.equal(readFileSync(join(home, ".cursor", "hooks.json"), "utf8"), text);
});

test("Cursor's hooks are left out when only the Cursor IDE is installed", () => {
  const { home, run } = agentsHome({ factory: false, cursorAgent: false });
  run("install", "--no-shell");
  assert.ok(!existsSync(join(home, ".cursor", "hooks.json")), "the IDE reads this file too");
  assert.equal(JSON.parse(run("doctor")).cursor, null, "not installed, so the dialog shows no ✕");
});

test("cursor-agent counts as installed under ~/.local/share/cursor-agent, off PATH", () => {
  const { home, run } = agentsHome({ factory: false, cursorAgent: false });
  mkdirSync(join(home, ".local", "share", "cursor-agent"), { recursive: true });
  run("install", "--no-shell");
  assert.ok(hasCursorHooks(JSON.parse(readFileSync(join(home, ".cursor", "hooks.json"), "utf8"))));
});

test("droid's hooks are left out while the droid CLI isn't installed", () => {
  const { home, run } = agentsHome({ cursor: false, droid: false });
  run("install", "--no-shell");
  assert.ok(!existsSync(join(home, ".factory", "settings.json")));
  assert.equal(JSON.parse(run("doctor")).droid, null);
});

test("a CLI in ~/.local/bin counts even when PATH doesn't have it", () => {
  const { home, run, json } = agentsHome({ cursor: false, droid: false });
  fakeCli(join(home, ".local", "bin"), "droid");
  run("install", "--no-shell");
  assert.ok(hasHooks(json(".factory", "settings.json")));
});

test("uninstall still cleans an agent whose CLI is gone", () => {
  const { bin, run, json } = agentsHome({ factory: false });
  run("install", "--no-shell");
  rmSync(join(bin, "cursor-agent"));
  run("uninstall");
  assert.deepEqual(json(".cursor", "hooks.json"), { version: 1 });
});

test("an agent file that isn't valid JSON skips that agent only", POSIX_HARNESS, () => {
  const { home, run, json } = agentsHome();
  const settings = join(home, ".factory", "settings.json");
  const broken = '{ // half-edited\n  "model": "x",\n';
  writeFileSync(settings, broken);
  const out = run("install");
  assert.match(out, /Skipped Droid: ~\/\.factory\/settings\.json is not valid JSON; fix it and run install again\./);
  assert.equal(readFileSync(settings, "utf8"), broken, "never overwritten");
  assert.ok(!existsSync(`${settings}.revive-backup`));
  assert.ok(hasHooks(json(".claude", "settings.json")), "agents before it are installed");
  assert.ok(hasCursorHooks(json(".cursor", "hooks.json")), "agents after it are installed");
  assert.ok(readFileSync(join(home, ".zshrc"), "utf8").includes("revive"), "the shell block is installed");
  const doctor = JSON.parse(run("doctor"));
  assert.equal(doctor.droid, false);
  assert.equal(doctor.cursor, true);
  assert.doesNotMatch(run("uninstall"), /Skipped/, "nothing of Revive's in it, so it isn't even read");
  assert.equal(readFileSync(settings, "utf8"), broken);
});

// ── Copilot CLI ─────────────────────────────────────────────────────────────

test("Copilot hooks are flat entries with a bash command, added once and removed whole", () => {
  const mine = { type: "command", bash: "./mine.sh", timeoutSec: 5 };
  const before = { version: 1, hooks: { SessionStart: [mine], PreToolUse: [mine] } };
  const once = withCopilotHooks(before);
  assert.deepEqual(withCopilotHooks(once), once, "installing again changes nothing");
  assert.ok(hasCopilotHooks(once));
  assert.deepEqual(once.hooks.SessionStart[0], mine);
  assert.match(once.hooks.SessionEnd[0].bash, /revive\.mjs.* hook --agent copilot$/);
  assert.equal(once.hooks.SessionEnd[0].timeoutSec, 10);
  assert.deepEqual(withCopilotHooks(once, { remove: true }), before);
  assert.deepEqual(withCopilotHooks(withCopilotHooks({}), { remove: true }), { version: 1 });
  assert.ok(!hasCopilotHooks({}));
});

test("Copilot's hooks go into their own file in ~/.copilot/hooks, which uninstall deletes", () => {
  const { home, run, json } = agentsHome({ factory: false, cursor: false, copilot: true });
  run("install", "--no-shell");
  const got = json(".copilot", "hooks", "herdr-revive.json");
  assert.equal(got.version, 1);
  assert.match(got.hooks.SessionStart[0].bash, /hook --agent copilot$/);
  assert.match(got.hooks.SessionEnd[0].bash, /hook --agent copilot$/);
  assert.equal(JSON.parse(run("doctor")).copilot, true);
  assert.match(run("install", "--no-shell"), /Nothing to change/);
  run("uninstall");
  assert.ok(!existsSync(join(home, ".copilot", "hooks", "herdr-revive.json")));
  assert.equal(JSON.parse(run("doctor")).copilot, false);
});

// Homebrew's and /usr/local's copilot count even off PATH: a machine with one can't run this.
const systemCopilot = ["/opt/homebrew/bin", "/usr/local/bin"].some((d) => existsSync(join(d, "copilot")));
test("Copilot's hooks are left out while only its folder is there", { skip: systemCopilot && "copilot is installed system-wide" }, () => {
  const app = agentsHome({ factory: false, cursor: false, copilot: true, copilotCli: false });
  app.run("install", "--no-shell");
  assert.ok(!existsSync(join(app.home, ".copilot", "hooks")), "~/.copilot alone is the app's or the editor's");
  assert.equal(JSON.parse(app.run("doctor")).copilot, null);
});

test("--no-copilot leaves Copilot alone", () => {
  const skip = agentsHome({ factory: false, cursor: false, copilot: true });
  skip.run("install", "--no-shell", "--no-copilot");
  assert.ok(!existsSync(join(skip.home, ".copilot", "hooks")));
});

// ── Muse ────────────────────────────────────────────────────────────────────

/**
 * A fake `muse`: `plugins install` copies the bundle into a cache and
 * `approve` trusts it, `inspect` answers like Muse 1.4.24, `remove` deletes it.
 * Every call is logged.
 */
const fakeMuse = (home) => {
  const dir = join(home, "fake-muse");
  mkdirSync(dir, { recursive: true });
  const cli = join(dir, "muse");
  writeFileSync(cli, `#!/bin/sh
d=${JSON.stringify(dir)}
echo "$*" >> "$d/calls.log"
[ "$1" = plugins ] || exit 2
[ -f "$d/broken" ] && { echo "muse crashed" >&2; exit 3; }
case "$2" in
  install)
    [ -f "$d/refuse-once" ] && { rm -f "$d/refuse-once"; echo "refused" >&2; exit 1; }
    rm -rf "$d/cache"; cp -R "$3" "$d/cache"; rm -f "$d/trusted" ;;
  approve) [ -d "$d/cache" ] && touch "$d/trusted" ;;
  remove) [ -d "$d/cache" ] || exit 1; rm -rf "$d/cache" "$d/trusted" ;;
  inspect)
    [ -d "$d/cache" ] || { echo "plugin \\\`$3\\\` is not installed" >&2; exit 1; }
    s=review_needed; [ -f "$d/trusted" ] && s=trusted_enabled
    printf '%s\\t0\\tenabled=true\\nruntime-capability\\tplugin:%s:hook:revive-end\\tstatus=%s\\nruntime-capability\\tplugin:%s:hook:revive-start\\tstatus=%s\\n' "$3" "$3" "$s" "$3" "$s" ;;
  *) exit 2 ;;
esac
`);
  chmodSync(cli, 0o755);
  const calls = () => (existsSync(join(dir, "calls.log")) ? readFileSync(join(dir, "calls.log"), "utf8").trim().split("\n") : []);
  return { cli, calls, cache: join(dir, "cache") };
};

/**
 * Runs the engine with a fake Muse, in a home of its own and with a bundle
 * folder of its own: the tests never touch the mod's real muse-plugin.
 */
const museHome = ({ cli = true } = {}) => {
  const { home } = bareHome();
  const m = fakeMuse(home);
  const bundle = join(home, "muse-plugin");
  const env = { ...process.env, HOME: home, USERPROFILE: home, REVIVE_MUSE_BUNDLE: bundle };
  delete env.XDG_STATE_HOME;
  if (cli) env.REVIVE_MUSE = m.cli;
  const go = (...args) => execFileSync(process.execPath, [ENGINE, ...args], { encoding: "utf8", env });
  // Install's warnings go to stderr.
  const both = (...args) => { const r = spawnSync(process.execPath, [ENGINE, ...args], { encoding: "utf8", env }); return r.stdout + r.stderr; };
  return { home, m, bundle, env, go, both, stamp: join(home, ".local", "state", "herdr-revive", "muse-plugin") };
};
const noInspect = (calls) => calls.filter((c) => !c.startsWith("plugins inspect"));

test("Muse's plugin is installed from a bundle naming the engine, trusted once, and removed whole", POSIX_HARNESS, () => {
  const { m, bundle, go, stamp } = museHome();
  assert.match(go("install", "--no-shell", "--no-codex"), /muse-plugin[\s\S]*Muse loads the plugin/);
  assert.deepEqual(noInspect(m.calls()), [`plugins install ${bundle} --scope user`, "plugins approve herdr-revive"]);
  assert.equal(readFileSync(stamp, "utf8").trim(), bundle);
  const manifest = JSON.parse(readFileSync(join(m.cache, ".muse-plugin", "plugin.json"), "utf8"));
  assert.equal(manifest.name, "herdr-revive");
  assert.deepEqual(manifest.when, { anyOf: [{ envPresent: "HC_TERMINAL_ID" }] });
  assert.deepEqual(manifest.capabilities.hooks.map((h) => [h.event, h.command[1]]), [["SessionStart", "hooks/session_start.sh"], ["SessionEnd", "hooks/session_end.sh"]]);
  for (const file of ["session_start.sh", "session_end.sh"]) {
    const lines = readFileSync(join(m.cache, "hooks", file), "utf8").trim().split("\n");
    // Muse's hooks get a reduced PATH: node by the path install ran with.
    assert.equal(lines.find((l) => l.startsWith("node=")), `node=${process.execPath}`);
    assert.equal(lines.pop(), `exec "$node" ${ENGINE} hook --agent muse`);
  }
  assert.equal(JSON.parse(go("doctor")).muse, true);
  const before = m.calls().length;
  assert.match(go("install", "--no-shell", "--no-codex"), /Nothing to change/);
  assert.deepEqual(noInspect(m.calls().slice(before)), [], "installed and trusted: left as it is");
  go("uninstall", "--no-shell");
  assert.ok(!existsSync(m.cache));
  assert.ok(m.calls().includes("plugins remove herdr-revive --delete-data"));
  assert.ok(!existsSync(bundle), "the bundle goes too");
  assert.ok(!existsSync(stamp));
  assert.equal(JSON.parse(go("doctor")).muse, false);
});

test("a Muse plugin left untrusted is trusted again by install", POSIX_HARNESS, () => {
  const { home, go } = museHome();
  go("install", "--no-shell", "--no-codex");
  rmSync(join(home, "fake-muse", "trusted"));
  assert.equal(JSON.parse(go("doctor")).muse, false);
  go("install", "--no-shell", "--no-codex");
  assert.equal(JSON.parse(go("doctor")).muse, true);
});

test("a Muse plugin another checkout installed since is installed from this one again", POSIX_HARNESS, () => {
  const { m, bundle, go, stamp } = museHome();
  go("install", "--no-shell", "--no-codex");
  writeFileSync(stamp, "/elsewhere/mods/revive/muse-plugin\n");
  const before = m.calls().length;
  go("install", "--no-shell", "--no-codex");
  assert.deepEqual(noInspect(m.calls().slice(before)), ["plugins remove herdr-revive", `plugins install ${bundle} --scope user`, "plugins approve herdr-revive"]);
  assert.equal(readFileSync(stamp, "utf8").trim(), bundle);
});

test("Muse in ~/.local/bin, off the app's PATH, is run by its path", POSIX_HARNESS, () => {
  const { home, m, env, go } = museHome({ cli: false });
  mkdirSync(join(home, ".local", "bin"), { recursive: true });
  symlinkSync(m.cli, join(home, ".local", "bin", "muse"));
  env.PATH = [dirname(process.execPath), "/usr/bin", "/bin"].join(delimiter);
  delete env.REVIVE_MUSE;
  go("install", "--no-shell", "--no-codex");
  assert.ok(existsSync(m.cache), "installed through ~/.local/bin/muse");
  assert.equal(JSON.parse(go("doctor")).muse, true);
});

test("a failing `muse plugins inspect` is no 'not installed': install and uninstall leave things as they are", POSIX_HARNESS, () => {
  const { home, m, bundle, go, both } = museHome();
  go("install", "--no-shell", "--no-codex");
  writeFileSync(join(home, "fake-muse", "broken"), "");
  const before = m.calls().length;
  assert.match(both("install", "--no-shell", "--no-codex"), /Couldn't install the Muse plugin: muse crashed/);
  assert.match(both("uninstall", "--no-shell"), /Couldn't remove the Muse plugin: muse crashed/);
  assert.deepEqual(noInspect(m.calls().slice(before)), []);
  assert.ok(existsSync(bundle) && existsSync(m.cache));
  assert.equal(JSON.parse(go("doctor")).muse, false);
});

test("a new Muse bundle that fails to install puts the old one back", POSIX_HARNESS, () => {
  const { home, m, bundle, go, both } = museHome();
  go("install", "--no-shell", "--no-codex");
  // An older version's bundle is the one installed; the new one is refused once.
  const old = (path) => writeFileSync(path, readFileSync(path, "utf8").replace(/"version": "[^"]*"/, '"version": "0.0.1"'));
  old(join(bundle, ".muse-plugin", "plugin.json"));
  old(join(m.cache, ".muse-plugin", "plugin.json"));
  writeFileSync(join(home, "fake-muse", "refuse-once"), "");
  assert.match(both("install", "--no-shell", "--no-codex"), /Couldn't install the Muse plugin: refused/);
  assert.match(readFileSync(join(m.cache, ".muse-plugin", "plugin.json"), "utf8"), /"version": "0.0.1"/, "the old plugin is back in Muse");
  assert.match(readFileSync(join(bundle, ".muse-plugin", "plugin.json"), "utf8"), /"version": "0.0.1"/, "and its files in the bundle");
  assert.equal(JSON.parse(go("doctor")).muse, true);
});

test("--no-muse leaves Muse alone, and without Muse doctor doesn't ask for its plugin", POSIX_HARNESS, () => {
  const { home } = bareHome();
  const m = fakeMuse(home);
  const env = { ...process.env, HOME: home, USERPROFILE: home, REVIVE_MUSE: m.cli };
  execFileSync(process.execPath, [ENGINE, "install", "--no-shell", "--no-codex", "--no-muse"], { encoding: "utf8", env });
  assert.deepEqual(m.calls(), []);
  delete env.REVIVE_MUSE;
  env.PATH = ["/usr/bin", "/bin"].join(delimiter);
  const doctor = JSON.parse(execFileSync(process.execPath, [ENGINE, "doctor"], { encoding: "utf8", env }));
  assert.equal(doctor.muse, null);
});

// ── Antigravity CLI (agy) ───────────────────────────────────────────────────

test("agy hooks add a revive group with SessionStart and Stop beside other groups, once, and remove it cleanly", () => {
  const before = { herdr: { PreInvocation: [{ type: "command", command: "herdr agent-hook", timeout: 10 }] } };
  const once = withAgyHooks(before);
  assert.deepEqual(withAgyHooks(once), once, "installing again changes nothing");
  assert.ok(hasAgyHooks(once));
  assert.deepEqual(once.herdr, before.herdr);
  assert.match(once.revive.SessionStart[0].command, /revive\.mjs.* hook --agent agy$/);
  assert.equal(once.revive.SessionStart[0].timeout, 30);
  assert.match(once.revive.Stop[0].command, /revive\.mjs.* hook --agent agy$/);
  assert.equal(once.revive.Stop[0].timeout, 30);

  // Outdated revive group is replaced cleanly.
  const stale = structuredClone(once);
  stale.revive.SessionStart[0].timeout = 5;
  assert.equal(withAgyHooks(stale).revive.SessionStart[0].timeout, 30);

  assert.deepEqual(withAgyHooks(once, { remove: true }), before);
  assert.deepEqual(withAgyHooks(withAgyHooks({}), { remove: true }), {});
  assert.ok(!hasAgyHooks({}));
});

test("agy hooks install into ~/.gemini/config/hooks.json, respect --no-agy, and require agy CLI", () => {
  const { run, json } = agentsHome({ factory: false, cursor: false, agy: true });
  run("install", "--no-shell");
  const hooks = json(".gemini", "config", "hooks.json");
  assert.ok(hasAgyHooks(hooks));
  assert.equal(JSON.parse(run("doctor")).agy, true);
  assert.match(run("install", "--no-shell"), /Nothing to change/);

  run("uninstall");
  assert.deepEqual(json(".gemini", "config", "hooks.json"), {});
  assert.equal(JSON.parse(run("doctor")).agy, false);

  // Skip via --no-agy.
  const skip = agentsHome({ factory: false, cursor: false, agy: true });
  skip.run("install", "--no-shell", "--no-agy");
  assert.ok(!existsSync(join(skip.home, ".gemini", "config", "hooks.json")));

  // Absent CLI (~/.gemini alone is IDE's).
  const noCli = agentsHome({ factory: false, cursor: false, agy: false });
  mkdirSync(join(noCli.home, ".gemini", "config"), { recursive: true });
  noCli.run("install", "--no-shell");
  assert.ok(!existsSync(join(noCli.home, ".gemini", "config", "hooks.json")));
  assert.equal(JSON.parse(noCli.run("doctor")).agy, null);
});

test("Grok's compatibility hooks use the home settings even with a Claude config override", POSIX_HARNESS, () => {
  const home = mkdtempSync(join(tmpdir(), "revive-grok-"));
  const claude = join(home, "claude-override");
  const bin = join(home, ".local", "bin");
  mkdirSync(claude);
  mkdirSync(bin, { recursive: true });
  const grok = join(bin, "grok");
  writeFileSync(grok, "#!/bin/sh\n", { mode: 0o755 });
  const override = join(claude, "settings.json");
  const settings = join(home, ".claude", "settings.json");
  writeFileSync(override, JSON.stringify(withHooks({ theme: "dark" })));
  const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: claude };
  const run = (...args) => execFileSync(process.execPath, [ENGINE, ...args], { encoding: "utf8", env });

  assert.equal(JSON.parse(run("doctor")).claude, true);
  assert.equal(JSON.parse(run("doctor")).grok, false);
  run("install", "--no-shell");
  for (const file of [settings, override]) {
    const doc = JSON.parse(readFileSync(file, "utf8"));
    assert.ok(hasHooks(doc));
    assert.equal(doc.hooks.SessionStart.length, 1);
  }
  assert.equal(JSON.parse(run("doctor")).grok, true);
  assert.match(run("install", "--no-shell"), /^Nothing to change\./);
  rmSync(grok);
  run("uninstall", "--no-shell");
  assert.deepEqual(JSON.parse(readFileSync(settings, "utf8")), {});
  assert.deepEqual(JSON.parse(readFileSync(override, "utf8")), { theme: "dark" });
});
