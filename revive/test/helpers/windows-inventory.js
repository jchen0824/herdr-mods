// Preloaded by the Windows inventory test in a fresh Node process.
import child from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import { nativeCodexLookup } from "../../mods/revive/lib/native.js";

Object.defineProperty(process, "platform", { value: "win32" });
process.getuid = undefined;
process.env.REVIVE_HC = "hc-test";
process.env.REVIVE_PS = "ps-test";
const terminal = { address: "t1", state: "live", keep: true, created_ms: 1,
  pid: 800, foreground: { pid: 801, argv: ["codex.exe"] }, labels: {} };
let probed = false;
child.execFile = () => assert.fail("unexpected command");
child.execFile[promisify.custom] = async (bin, args, options) => {
  if (bin === "hc-test") return { stdout: JSON.stringify(args[0] === "ls" ? { terminals: [terminal] } : terminal) };
  assert.equal(bin, "ps-test");
  assert.equal(options.env.REVIVE_PIDS, "", "full table, to find a wrapped agent's child");
  probed = true;
  const rows = process.env.TEST_FOREGROUND === "live" ? [{ p: 801, pp: 800, s: "2026-01-01T00:00:00Z", c: "codex.exe" }] : [];
  return { stdout: JSON.stringify(rows) };
};
syncBuiltinESMExports();
const unreadable = new Proxy({}, { get: () => assert.fail("native evidence read before getuid gate") });
assert.equal(nativeCodexLookup(() => assert.fail())(unreadable, unreadable), null);
process.on("exit", () => assert.ok(probed, "expected a Win32_Process query"));
