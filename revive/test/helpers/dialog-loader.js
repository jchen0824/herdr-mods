// Keep the real dialog and lib/* modules. Only the desktop host is missing in Node.
export function resolve(specifier, context, nextResolve) {
  if (["gpui-kit", "gpui-base", "herdr"].includes(specifier)) {
    return { url: new URL("./dialog.js", import.meta.url).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
