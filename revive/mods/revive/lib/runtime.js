// Herdr 0.1.19 runs exec() inside the selected WSL distro, while appHome()
// still names the Windows folder containing this mod.
const inWsl = (api) => {
  try { return Boolean(api.settings?.()?.wsl); } catch { return false; }
};

export const onWindows = (api) => {
  try { return api.window?.()?.platform === "windows" && !inWsl(api); } catch { return false; }
};

export function engineRunner(api) {
  return async (args) => {
    let path = `${api.appHome()}/mods/revive/revive.mjs`;
    let r;
    try {
      if (inWsl(api)) {
        const converted = await api.exec("wslpath", ["-u", path]);
        path = converted.stdout.trim();
        if (converted.code !== 0 || !path.startsWith("/")) {
          return { ok: false, error: converted.stderr.trim() || "Couldn't resolve Revive's folder inside WSL." };
        }
      }
      r = await api.exec("node", [path, ...args]);
    } catch (e) { return { ok: false, error: `Couldn't run Revive: ${e}` }; }
    if (r.code !== 0) return { ok: false, error: (r.stderr || r.stdout).trim() || `revive.mjs exited ${r.code}` };
    return { ok: true, out: r.stdout };
  };
}
