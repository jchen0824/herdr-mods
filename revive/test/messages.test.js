import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, chmodSync, symlinkSync, statSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULTS, BOOT_SLACK_MS, bootTime, messagesFile, readMessages, writeMessages, rebooted, greeting } from "../mods/revive/lib/messages.js";
import { POSIX_HARNESS, WINDOWS, WINDOWS_ONLY } from "./helpers/platform.js";

// A folder only this user can change: the file is read only from one. On
// Windows the runner's TEMP can be shared, so, as the snapshot tests do, it is
// a tree under the user profile with its ACL cut down to this user.
const made = [];
after(() => { for (const d of made) rmSync(d, { recursive: true, force: true }); });
function dir() {
  const d = realpathSync(mkdtempSync(join(WINDOWS ? homedir() : tmpdir(), "revive-messages-")));
  made.push(d);
  if (WINDOWS) {
    // Git for Windows also ships a whoami.exe with different arguments.
    const system = join(process.env.SystemRoot, "System32");
    const user = execFileSync(join(system, "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8" });
    execFileSync(join(system, "icacls.exe"), [d, "/inheritance:r", "/grant:r", `*${user.match(/S-1-[\d-]+/)[0]}:(OI)(CI)F`]);
  }
  return d;
}

test("the messages file lives under XDG_STATE_HOME, or REVIVE_MESSAGES", () => {
  assert.equal(messagesFile({ XDG_STATE_HOME: "/s", HOME: "/h" }), join("/s", "herdr-revive", "messages.json"));
  assert.equal(messagesFile({ REVIVE_MESSAGES: "/x/m.json", XDG_STATE_HOME: "/s" }), "/x/m.json");
  // A relative one would resolve against the folder a shell starts in, a checkout's say.
  assert.equal(messagesFile({ XDG_STATE_HOME: "state", HOME: "/h" }), join("/h", ".local", "state", "herdr-revive", "messages.json"));
  assert.equal(messagesFile({ REVIVE_MESSAGES: "m.json", HOME: "/h" }), join("/h", ".local", "state", "herdr-revive", "messages.json"), "a relative override too");
});

test("only a plain file only this user can read and write is read", POSIX_HARNESS, () => {
  const d = dir();
  const f = join(d, "messages.json");
  writeMessages(f, { post: "Back.", postOn: true });
  assert.equal(readMessages(f).postOn, true);
  chmodSync(f, 0o666);
  assert.deepEqual(readMessages(f), { ...DEFAULTS, postOn: false }, "others may write it");
  chmodSync(f, 0o644);
  assert.deepEqual(readMessages(f), { ...DEFAULTS, postOn: false }, "others may read it");
  chmodSync(f, 0o600);
  const link = join(d, "link.json");
  symlinkSync(f, link);
  assert.deepEqual(readMessages(link), { ...DEFAULTS, postOn: false }, "a link");
  // A folder others can write to, where the file could be swapped.
  const open = join(d, "open");
  writeMessages(join(open, "messages.json"), { postOn: true });
  chmodSync(open, 0o777);
  assert.equal(readMessages(join(open, "messages.json")).postOn, false);
  assert.throws(() => writeMessages(join(open, "messages.json"), { postOn: true }));
});

test("a FIFO without a writer returns defaults without blocking shell startup", POSIX_HARNESS, () => {
  const file = join(dir(), "messages.json");
  execFileSync("mkfifo", [file]);
  const out = execFileSync(process.execPath, ["mods/revive/revive.mjs", "messages"], {
    env: { ...process.env, REVIVE_MESSAGES: file }, encoding: "utf8", timeout: 3000,
  });
  assert.deepEqual(JSON.parse(out), { ...DEFAULTS, postOn: false, defaults: DEFAULTS });
});

test("Windows refuses to save messages with shared inherited access", WINDOWS_ONLY, () => {
  const d = dir();
  execFileSync(join(process.env.SystemRoot, "System32", "icacls.exe"), [d, "/grant", "*S-1-1-0:(OI)(CI)R"]);
  const file = join(d, "state", "messages.json");
  assert.throws(() => writeMessages(file, { pre: "Private" }), /private|unsafe/i);
  assert.equal(existsSync(file), false);
});

test("the file is written private to this user, and leaves no temporary file behind", POSIX_HARNESS, () => {
  const d = dir();
  const f = join(d, "state", "messages.json");
  writeMessages(f, { pre: "Save." });
  assert.equal(statSync(f).mode & 0o077, 0);
  assert.deepEqual(readdirSync(join(d, "state")), ["messages.json"]);
});

test("without a file, or with a broken one, the defaults apply and the post-reboot message is off", () => {
  const d = dir();
  assert.deepEqual(readMessages(join(d, "none.json")), { ...DEFAULTS, postOn: false });
  writeFileSync(join(d, "bad.json"), "{nope");
  assert.deepEqual(readMessages(join(d, "bad.json")), { ...DEFAULTS, postOn: false });
  writeFileSync(join(d, "odd.json"), JSON.stringify({ pre: 3, post: null, postOn: "yes" }));
  assert.deepEqual(readMessages(join(d, "odd.json")), { ...DEFAULTS, postOn: false });
});

test("the defaults say what the feature is for", () => {
  assert.match(DEFAULTS.pre, /about to be rebooted/);
  assert.match(DEFAULTS.post, /restored after the machine rebooted/);
});

test("changes are kept, and only what differs from the defaults is written", () => {
  const f = join(dir(), "sub", "messages.json");
  assert.deepEqual(writeMessages(f, { pre: "Save your work.", postOn: true }), { pre: "Save your work.", post: DEFAULTS.post, postOn: true });
  assert.deepEqual(readMessages(f), { pre: "Save your work.", post: DEFAULTS.post, postOn: true });
  writeMessages(f, { pre: DEFAULTS.pre, post: "" });
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")), { post: "", postOn: true });
  assert.equal(readMessages(f).post, "");
  writeMessages(f, { post: DEFAULTS.post, postOn: false });
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")), {});
  assert.ok(existsSync(f));
});

test("a record that keeps its boot is rebooted only when a later boot is clearly another", () => {
  assert.equal(rebooted({ boot: 1_000_000, at: 5 }, 1_000_000 + BOOT_SLACK_MS + 1), true);
  assert.equal(rebooted({ boot: 1_000_000, at: 5 }, 1_000_000 + 2000), false, "the same boot, worked out a little differently");
  // Resumed outside Revive after a reboot: its SessionStart moved boot on, though at stayed old.
  assert.equal(rebooted({ boot: 9_000_000, at: 1000, resumed: 1500 }, 9_000_000), false);
});

test("the boot time, or null when the uptime can't be read, which is never a reboot", () => {
  assert.equal(bootTime({ REVIVE_BOOT_MS: "1234" }), 1234);
  const real = bootTime({});
  assert.ok(real > 0 && real <= Date.now());
  const refused = bootTime({}, () => { throw new Error("uv_uptime returned EPERM"); });
  assert.equal(refused, null);
  assert.equal(rebooted({ boot: 1000, at: 1000 }, refused), false);
  assert.equal(greeting({ post: "Back.", postOn: true }, { at: 1000 }, refused), null);
});

test("a resume with unavailable uptime supersedes a stale boot label on a core restart", () => {
  const rec = { boot: 1_000_000, at: 1_100_000, resumed: 2_200_000 };
  const on = { post: "Back.", postOn: true };
  assert.equal(greeting(on, rec, 2_000_000), null);
  assert.equal(greeting(on, rec, 3_000_000), "Back.");
  assert.equal(rebooted({ boot: 1_000_000, at: 2_200_000 }, 2_000_000), false);
});

test("without boot, a reboot is a boot newer than both the record and its last resume", () => {
  assert.equal(rebooted({ at: 1000 }, 2000), true);
  assert.equal(rebooted({ at: 3000 }, 2000), false, "core restart: the machine was up before the record");
  assert.equal(rebooted({ at: 1000, resumed: 2500 }, 2000), false, "resumed since the boot already");
  assert.equal(rebooted({ at: 1000, resumed: 1500 }, 2000), true);
  assert.equal(rebooted({}, 2000), false, "no time on record: never");
  assert.equal(rebooted({ at: null, resumed: null }, 2000), false);
  assert.equal(rebooted({ at: 1000 }, NaN), false);
});

test("the greeting goes only when it is on, not empty, and after a reboot", () => {
  const on = { pre: "p", post: "Back after a reboot.", postOn: true };
  assert.equal(greeting(on, { at: 1000 }, 2000), "Back after a reboot.");
  assert.equal(greeting({ ...on, postOn: false }, { at: 1000 }, 2000), null);
  assert.equal(greeting({ ...on, post: "  \n" }, { at: 1000 }, 2000), null);
  assert.equal(greeting(on, { at: 3000 }, 2000), null);
  assert.equal(greeting(on, null, 2000), null);
});
