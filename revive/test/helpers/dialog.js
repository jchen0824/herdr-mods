// A description tree, not a layout engine. Keep event handlers and the properties
// that affect interaction. Style methods just continue the builder chain.
export class View {}
export function div() {
  const node = {
    items: [],
    pointer: false, scroll: false, key: null,
    id(id) { this.key = id; return this; },
    child(value) { this.items.push(value); return this; },
    children(values) { this.items.push(...values); return this; },
    when(condition, build) { return condition ? build(this) : this; },
    on_click(fn) { this.click = fn; return this; },
    on_key_down(fn) { this.keyDown = fn; return this; },
    overflow_y_scroll() { this.scroll = true; return this; },
    max_h(height) { this.heightLimit = height; return this; },
    cursor_pointer() { this.pointer = true; return this; },
  };
  return new Proxy(node, {
    get(target, key, receiver) {
      return key in target || typeof key !== "string" ? target[key] : () => receiver;
    },
  });
}
export { div as v_flex, div as h_flex, div as svg, div as image };
export const Scrollbar = { vertical: div };
export const Input = { new: div };
export const InputState = {
  new: () => ({
    set_value(text) { this.text = text; },
    value() { return this.text; },
    on(event, fn) { this[event] = fn; },
    focus() {},
  }),
};

// node:test runs this file's tests serially. Each mount replaces the host.
let host;
export const checking = () => host.checking;
export const theme = () => ({});
export const focused = () => ({ terminal: "t1" });
export const spaces = () => [{ active: true, machine: host.remote }];
export const home = () => "/home/test";
export const appHome = () => "/app";
export const props = () => ({ overlay: "revive" });
export const closeOverlay = () => { host.closed = true; };
export const shared = () => null;
export function setShared() {}
export function notify() {}
export function run(action, options) {
  host.actions.push([action, options]);
  if (host.rejectOpen && action === "terminal.open") throw new Error("Rejected");
}
export async function exec(_bin, [_script, ...args]) {
  host.calls.push(args);
  const response = host.replies.shift();
  if (response instanceof Error) return { code: 1, stderr: response.message };
  return { code: 0, stdout: JSON.stringify(response) ?? "" };
}

export function mount(Dialog, entries) {
  host = { checking: true, calls: [], replies: [], actions: [], focuses: 0, holdTimers: false, timers: [] };
  const tasks = [];
  const cx = {
    notify() {}, stop_propagation() {},
    focus_handle: () => ({ focus() { host.focuses++; } }),
    // A timer fires at once, unless the test holds timers to fire them itself.
    timer: { after: (_ms, fn) => (host.holdTimers ? host.timers.push(fn) : fn()) },
    spawn: fn => tasks.push(fn),
  };
  const view = new Dialog();
  view.init({}, cx); // Skip startup polling and update checks.
  host.checking = false;
  view.entries = entries;
  const render = () => view.render(cx);
  const get = id => {
    const node = find(render(), id);
    if (!node) throw new Error(`Missing control: ${id}`);
    return node;
  };
  const click = id => get(id).click({}, cx);
  const key = key => render().keyDown({ key }, cx);
  async function settle(...replies) {
    host.replies.push(...replies);
    while (tasks.length) await tasks.shift()(cx);
    if (host.replies.length) throw new Error("Unused engine response");
  }
  return { host, view, cx, render, get, click, key, settle };
}

export function find(node, id) {
  if (node.key === id) return node;
  for (const child of node.items ?? []) {
    const match = find(child, id);
    if (match) return match;
  }
}

export function labels(node) {
  return typeof node === "string" ? node : node.items.map(labels).join(" ");
}

export const Textarea = Input;
export const TextareaState = {
  new: ({ value }) => ({ ...InputState.new(), text: value, set_auto_grow() {} }),
};
