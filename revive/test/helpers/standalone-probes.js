// Loaded only by the standalone worktree test via --import.
import fs from "node:fs";
import child from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { promisify } from "node:util";

const readlink = fs.readlinkSync;
fs.readlinkSync = (path, ...args) => path === "/proc/801/exe" ? process.env.TEST_EXE : readlink(path, ...args);

const execFile = child.execFile;
const run = promisify(execFile);
child.execFile = (...args) => execFile(...args);
child.execFile[promisify.custom] = async (bin, args, options) => {
  if (bin !== "/usr/sbin/lsof") return run(bin, args, options);
  if (args.join(" ") !== "-a -p 801 -d txt -Fn") throw new Error("unexpected lsof arguments");
  return { stdout: "p801\nn" + process.env.TEST_EXE + "\n" };
};
syncBuiltinESMExports();
