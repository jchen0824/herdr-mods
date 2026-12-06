"use strict";

const POLL_MS = 2500;
const MS_PER_SECOND = 1000, MINUTE = 60, HOUR = 3600, DAY = 86400;
const SOURCE_TAIL = 2;
const STATUS = { working: "Working", ready: "Ready for review", changes_requested: "Changes requested", approved: "Approved" };
const KIND = { html: "HTML", markdown: "MD", image: "IMG", svg: "SVG", pdf: "PDF", code: "CODE", url: "URL" };

const $ = (id) => document.getElementById(id);
const chosen = new Set();
let artifacts = [];
let shownAs = null;

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "checked") el.checked = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.replaceChildren(...kids.flat(Infinity).filter((kid) => kid !== null && kid !== undefined && kid !== false));
  return el;
}

function ago(iso) {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / MS_PER_SECOND);
  if (s < MINUTE) return "just now";
  if (s < HOUR) return `${Math.floor(s / MINUTE)} min ago`;
  if (s < DAY) return `${Math.floor(s / HOUR)} h ago`;
  return `${Math.floor(s / DAY)} d ago`;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const shortSource = (a) => (a.kind === "url" ? a.source.replace(/^https?:\/\//, "") : a.source.split("/").slice(-SOURCE_TAIL).join("/"));
const reviewPath = (ids) => `/review/${ids.map(encodeURIComponent).join(",")}`;
const matches = (a, needle) => !needle || a.title.toLowerCase().includes(needle) || a.source.toLowerCase().includes(needle);

function toggle(id, on) {
  if (on) chosen.add(id);
  else chosen.delete(id);
  render();
}

function row(a) {
  const open = a.open_comments;
  return h("li", { class: chosen.has(a.id) ? "item sel" : "item", "data-id": a.id },
    h("label", { class: "pick" },
      h("input", { type: "checkbox", checked: chosen.has(a.id), "aria-label": `Select ${a.title} to review side by side`,
        onchange: (e) => toggle(a.id, e.target.checked) })),
    h("a", { class: "open", href: reviewPath([a.id]) },
      h("span", { class: "what" },
        h("span", { class: "kind mono", "aria-hidden": "true" }, KIND[a.kind] || a.kind.toUpperCase()),
        h("span", { class: "name" },
          h("span", { class: "title" }, h("span", null, a.title), h("span", { class: "version mono" }, `v${a.version}`)),
          h("span", { class: "source mono", title: a.source }, shortSource(a)))),
      h("span", { class: "facts" },
        a.recipient
          ? h("span", { class: "by agent", title: "Comments go to this terminal" }, "Agent ", h("span", { class: "mono" }, a.recipient))
          : h("span", { class: "by" }, "A person"),
        open
          ? h("span", { class: "talk some", "aria-label": plural(open, "open comment") }, h("span", { class: "pin" }, String(open)), "open")
          : h("span", { class: "talk" }, "No comments"),
        h("span", { class: "state" }, h("span", { class: `pill ${a.status}` }, STATUS[a.status] || a.status)),
        h("time", { class: "when", datetime: a.updated }, ago(a.updated)))));
}

function focusedControl() {
  const active = document.activeElement;
  const item = active?.closest?.("#list .item");
  return item ? { id: item.dataset.id, control: active.localName } : null;
}

function render() {
  const needle = $("search").value.trim().toLowerCase();
  const shown = artifacts.filter((a) => matches(a, needle));
  const ids = artifacts.filter((a) => chosen.has(a.id)).map((a) => a.id);
  const key = JSON.stringify([shown.map((a) => [a, ago(a.updated)]), ids]);
  if (key === shownAs) return;
  shownAs = key;

  const empty = artifacts.length === 0;
  $("empty").hidden = !empty;
  $("head").hidden = $("list").hidden = empty;
  $("count").textContent = plural(artifacts.length, "artifact");
  const focused = focusedControl();
  $("list").replaceChildren(...(shown.length ? shown.map(row) : [h("li", { class: "none" }, "Nothing matches that search.")]));
  if (focused) $("list").querySelector(`.item[data-id="${CSS.escape(focused.id)}"] ${focused.control}`)?.focus();

  $("chosen").hidden = ids.length === 0;
  $("chosen-count").textContent = `${ids.length} selected`;
  $("open").textContent = ids.length > 1 ? "Review side by side" : "Review";
  $("open").href = reviewPath(ids);
}

async function refresh() {
  try {
    const r = await fetch("/api/artifacts");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    artifacts = await r.json();
    for (const id of [...chosen]) if (!artifacts.some((a) => a.id === id)) chosen.delete(id);
    $("problem").hidden = true;
    render();
  } catch (e) {
    $("problem").textContent = `Could not load the list: ${e.message}`;
    $("problem").hidden = false;
  }
}

$("host").textContent = location.host;
$("search").addEventListener("input", render);
$("clear").addEventListener("click", () => { chosen.clear(); render(); });
setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
refresh();
