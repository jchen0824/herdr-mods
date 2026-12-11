import { test } from "node:test";
import assert from "node:assert/strict";
import { engineRunner, onWindows } from "../mods/revive/lib/runtime.js";

test("the engine runs with a host path outside WSL", async () => {
  const calls = [];
  const exec = async (...args) => { calls.push(args); return { code: 0, stdout: "{}", stderr: "" }; };
  const run = engineRunner({ exec, appHome: () => "/home/me/.config/herdr-app" });
  assert.deepEqual(await run(["list"]), { ok: true, out: "{}" });
  assert.deepEqual(calls, [["node", ["/home/me/.config/herdr-app/mods/revive/revive.mjs", "list"]]]);
});

test("WSL converts the app's Windows path before running the Linux engine", async () => {
  const calls = [];
  const exec = async (...args) => {
    calls.push(args);
    return args[0] === "wslpath"
      ? { code: 0, stdout: "/windows/Users/A Name/.config/herdr-app/mods/revive/revive.mjs\n", stderr: "" }
      : { code: 0, stdout: "{}", stderr: "" };
  };
  const api = { exec, appHome: () => "C:\\Users\\A Name\\.config\\herdr-app", settings: () => ({ wsl: "Ubuntu" }), window: () => ({ platform: "windows" }) };
  assert.equal(onWindows(api), false, "commands to copy use POSIX syntax in WSL");
  assert.deepEqual(await engineRunner(api)(["list"]), { ok: true, out: "{}" });
  assert.deepEqual(calls, [
    ["wslpath", ["-u", "C:\\Users\\A Name\\.config\\herdr-app/mods/revive/revive.mjs"]],
    ["node", ["/windows/Users/A Name/.config/herdr-app/mods/revive/revive.mjs", "list"]],
  ]);
});

test("a failed WSL path conversion never starts node with a host path", async () => {
  for (const result of [{ code: 1, stdout: "", stderr: "no mount" }, { code: 0, stdout: "", stderr: "" }]) {
    const calls = [];
    const run = engineRunner({ appHome: () => "C:/Herdr", settings: () => ({ wsl: "Ubuntu" }), exec: async (...args) => { calls.push(args); return result; } });
    assert.equal((await run(["install"])).ok, false);
    assert.equal(calls.length, 1);
    assert.equal(calls[0][0], "wslpath");
  }
});

test("native Windows and older apps keep their platform behavior", () => {
  assert.equal(onWindows({ window: () => ({ platform: "windows" }) }), true);
  assert.equal(onWindows({ window: () => ({ platform: "macos" }) }), false);
  assert.equal(onWindows({}), false);
});
