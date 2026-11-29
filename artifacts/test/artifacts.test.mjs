// The Artifacts mod's parts without UI: command lines, shaping list/show JSON, naming authors and
// anchors, the review address, and the errors the person sees. `herdr` is kube's stub.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { calls, replies, setHandler } from "../../kube/test/herdr-stub.mjs";
import * as A from "../mods/artifacts/artifacts.js";
import * as Demo from "../mods/artifacts/demo.js";

const NOW = Date.parse("2026-01-10T12:00:00Z");
const AGENTS = [{ address: "t7", program: { name: "Claude Code" }, pane_name: null }, { address: "t8", program: { name: "Codex" }, pane_name: "reviewer" }];

beforeEach(() => { calls.length = 0; replies.length = 0; setHandler(null); });

const LIST = [
  { id: "a-1", title: "Old", kind: "html", status: "approved", first_publisher: null, updated: "2026-01-08T12:00:00Z", version: 2, open_comments: 0, source: "/x/a.html" },
  { id: "b-2", title: "New", kind: "url", status: "ready", first_publisher: "t7", updated: "2026-01-10T11:55:00Z", version: 1, open_comments: 2, source: "http://localhost:5173/" },
  { id: "c-3", title: "Gone", kind: "markdown", status: "ready", first_publisher: "t42", updated: "2026-01-10T09:00:00Z", version: 3, open_comments: 0, source: "/x/c.md" },
];

test("library rows filter by status, newest first, with publisher and age", () => {
  const rows = A.libraryRows(LIST, "ready", AGENTS, NOW);
  assert.deepEqual(rows.map((r) => r.id), ["b-2", "c-3"]);
  assert.deepEqual(rows[0], {
    id: "b-2", title: "New", kind: "url", version: 1, status: "ready", statusLabel: "Needs review",
    open: 2, publisher: "Claude Code (t7)", changed: "5m ago",
  });
  assert.equal(rows[1].publisher, "t42", "a terminal that is gone shows its address");
  const all = A.libraryRows(LIST, "all", AGENTS, NOW);
  assert.deepEqual(all.map((r) => r.id), ["b-2", "c-3", "a-1"]);
  assert.equal(all[2].publisher, "a person");
  assert.equal(all[2].changed, "2d ago");
  assert.deepEqual(A.counts(LIST), { all: 3, working: 0, ready: 2, changes_requested: 0, approved: 1 });
});

const SHOW = {
  artifact: {
    id: "p-1", title: "Page", kind: "html", source: "/x/p.html", status: "changes_requested", first_publisher: "t7",
    created: "2026-01-10T10:00:00Z", updated: "2026-01-10T11:00:00Z",
    versions: [
      { n: 1, at: "2026-01-10T10:00:00Z", file: "p.html", hash: "1", note: "First", resolves: [] },
      { n: 2, at: "2026-01-10T11:00:00Z", file: "p.html", hash: "2", note: null, resolves: ["c_1"] },
    ],
  },
  comments: [
    { id: "c_1", version: 1, anchor: { kind: "pin", x: 0.5, y: 0.5, label: null }, body: "Bigger", author: { kind: "person" },
      sent_to_agent: true, at: "2026-01-10T10:30:00Z", open: false, resolved_in: 2,
      replies: [{ author: { kind: "terminal", address: "t7" }, body: "Done", at: "2026-01-10T11:00:00Z" }] },
    { id: "c_2", version: 2, anchor: null, body: "Ship it?", author: { kind: "terminal", address: "t9" },
      sent_to_agent: false, at: "2026-01-10T11:59:30Z", open: true, resolved_in: null, replies: [] },
    { id: "c_3", version: 2, anchor: { kind: "text", quote: "x", line: null }, body: "Hm", author: { kind: "person" },
      sent_to_agent: false, at: "2026-01-10T11:59:30Z", open: false, resolved_in: null, replies: [] },
  ],
};

test("the artifact screen: header, versions newest first, threads", () => {
  const v = A.artifactView(SHOW, AGENTS, NOW);
  assert.equal(v.publisher, "Claude Code (t7)");
  assert.equal(v.statusLabel, "Changes requested");
  assert.equal(v.canSend, true);
  assert.deepEqual(v.latest, { n: 2, note: "", when: "1h ago" });
  assert.deepEqual(v.versions.map((x) => [x.n, x.resolves]), [[2, 1], [1, 0]]);
  assert.equal(v.openCount, 1);
  const [one, two, three] = v.threads;
  assert.deepEqual(one, {
    id: "c_1", anchor: "Pinned on the page", author: "You", body: "Bigger", when: "1h ago", version: 1, open: false,
    state: "Resolved in v2", sent: true, replies: [{ author: "Claude Code (t7)", body: "Done", when: "1h ago" }],
  });
  assert.equal(two.anchor, "On the whole artifact");
  assert.equal(two.author, "t9");
  assert.equal(two.state, "Open");
  assert.equal(two.sent, false);
  assert.equal(three.state, "Resolved");
  assert.equal(A.artifactView({ ...SHOW, artifact: { ...SHOW.artifact, first_publisher: null } }).canSend, false);
});

test("anchors in words, for every kind, with and without a page", () => {
  assert.equal(A.anchorWords(null), "On the whole artifact");
  assert.equal(A.anchorWords({ kind: "pin", x: 0.1, y: 0.2, label: null }), "Pinned on the page");
  assert.equal(A.anchorWords({ kind: "pin", x: 0.1, y: 0.2, label: "the logo", page: "about.html" }), "Pinned on the logo on about.html");
  assert.equal(A.anchorWords({ kind: "pin", x: 0.1, y: 0.2, label: null, page: "/app?x=1" }), "Pinned on the page on /app?x=1");
  assert.equal(A.anchorWords({ kind: "text", quote: "Hello\n  world", line: 4 }), "On the text “Hello world”, line 4");
  assert.equal(A.anchorWords({ kind: "text", quote: "Hi", line: null }), "On the text “Hi”");
  assert.equal(A.anchorWords({ kind: "text", quote: "x".repeat(200), line: null }).length, "On the text “”".length + 80);
  assert.equal(A.anchorWords({ kind: "element", selector: "a", label: "a.btn", text: "Book a demo", x: 0.5, y: 0.5 }), "On a.btn “Book a demo”");
  assert.equal(A.anchorWords({ kind: "element", selector: "a", label: "a.btn", text: null, x: 0.5, y: 0.5, page: "pricing.html" }), "On a.btn on pricing.html");
  assert.equal(A.anchorWords({ kind: "element", selector: "div", label: null, text: null, x: 0.5, y: 0.5 }), "On an element");
});

test("authors in words, for every kind", () => {
  assert.equal(A.authorName({ kind: "person" }, AGENTS), "You");
  assert.equal(A.authorName({ kind: "terminal", address: "t7" }, AGENTS), "Claude Code (t7)");
  assert.equal(A.authorName({ kind: "terminal", address: "t8" }, AGENTS), "reviewer (t8)", "a named pane wins");
  assert.equal(A.authorName({ kind: "terminal", address: "t3" }, AGENTS), "t3");
  assert.equal(A.publisherName(null, AGENTS), "a person");
});

test("the review address for one and several artifacts", () => {
  assert.equal(A.reviewUrl("p-1"), "http://127.0.0.1:7501/review/p-1");
  assert.equal(A.reviewUrl(["p-1", "q-2", "r-3"]), "http://127.0.0.1:7501/review/p-1,q-2,r-3");
  assert.throws(() => A.reviewUrl([]), /no artifact/);
});

test("the command lines", async () => {
  const c = A.commands;
  assert.deepEqual(c.comment("p-1", "Make it blue"), ["comment", "--author", "person", "--", "p-1", "Make it blue"]);
  assert.deepEqual(c.reply("c_1", "ok"), ["reply", "--author", "person", "--", "c_1", "ok"]);
  assert.deepEqual(c.resolve("c_1"), ["resolve", "c_1"]);
  assert.deepEqual(c.reopen("c_1"), ["reopen", "c_1"]);
  assert.deepEqual(c.send("c_1"), ["send", "c_1"]);
  assert.deepEqual(c.status("p-1", "approved"), ["status", "p-1", "approved"]);
  assert.deepEqual(c.status("p-1", "changes_requested"), ["status", "p-1", "changes_requested"]);
  assert.throws(() => c.status("p-1", "done"), /not a status/);
  replies.push({ code: 0, stdout: '{"artifact":"p-1","comment":{"id":"c_9"}}', stderr: "" });
  const out = await A.cli(c.comment("p-1", "--not-a-flag"));
  assert.equal(out.comment.id, "c_9");
  assert.deepEqual(calls[0], ["herdr-artifact", "comment", "--json", "--author", "person", "--", "p-1", "--not-a-flag"]);
});

test("the binary is found in ~/.local/bin when it is not on Herdr's PATH", async () => {
  A.forgetProgram();
  const local = "/home/test/.local/bin/herdr-artifact";
  setHandler((cmd) => { if (cmd !== local) throw new Error("spawn herdr-artifact ENOENT"); return { code: 0, stdout: "[]", stderr: "" }; });
  assert.deepEqual(await A.cli(["list"]), []);
  assert.deepEqual(calls.map((c) => c[0]), ["herdr-artifact", local]);
  calls.length = 0;
  await A.cli(["list"]);
  assert.deepEqual(calls.map((c) => c[0]), [local], "the place that answered is used from then on");
  const hcCalls = [];
  await A.openReview("p-1", { hc: async (args) => { hcCalls.push(args); return { code: 0, stdout: "", stderr: "" }; },
    run: async () => ({ code: 0, stdout: "", stderr: "" }), get: (() => { let n = 0; return async () => { n += 1; if (n < 2) throw new Error("refused"); return { status: 200 }; }; })() });
  assert.equal(hcCalls[0].at(-2), local, "the review server starts from the same place");
  A.forgetProgram();
});

test("errors: a missing binary, a failed command, output that isn't JSON", async () => {
  setHandler(() => { throw new Error("spawn herdr-artifact ENOENT"); });
  await assert.rejects(A.cli(["list"]), (e) => e.missing && e.message === A.MISSING
    && e.message.indexOf(A.INSTALL) >= 0 && e.message.indexOf(A.INSTALL) < e.message.indexOf("just install"));
  setHandler(() => ({ code: 127, stdout: "", stderr: "command not found" }));
  await assert.rejects(A.cli(["list"]), (e) => e.missing);
  setHandler(() => ({ code: 1, stdout: '{"error":"t7 is not running an agent now: the comment is saved, not sent"}', stderr: "" }));
  await assert.rejects(A.cli(["send", "c_1"]), (e) => !e.missing && e.message === "t7 is not running an agent now: the comment is saved, not sent");
  setHandler(() => ({ code: 2, stdout: "", stderr: "error: unexpected argument\n" }));
  await assert.rejects(A.cli(["list"]), { message: "error: unexpected argument" });
  setHandler(() => ({ code: 0, stdout: "[]", stderr: "" }));
  assert.deepEqual(await A.cli(["list"]), []);
});

test("a reply on a sent thread goes to the agent; on an unsent one it stays a note", async () => {
  replies.push({ code: 0, stdout: '{"artifact":"p-1","comment":{"id":"c_1"}}', stderr: "" });
  assert.deepEqual(await A.reply("c_1", "Thanks", false), { text: "Reply saved." });
  assert.deepEqual(calls, [["herdr-artifact", "reply", "--json", "--author", "person", "--", "c_1", "Thanks"]]);

  calls.length = 0;
  replies.push({ code: 0, stdout: '{"artifact":"p-1","comment":{"id":"c_1"}}', stderr: "" },
    { code: 0, stdout: '{"artifact":"p-1","comment":"c_1","terminal":"t7"}', stderr: "" });
  assert.deepEqual(await A.reply("c_1", "Smaller", true), { text: "Reply saved and sent to the agent." });
  assert.deepEqual(calls, [
    ["herdr-artifact", "reply", "--json", "--author", "person", "--", "c_1", "Smaller"],
    ["herdr-artifact", "send", "--json", "c_1"],
  ]);

  // send refuses: the reply is saved and its reason is shown.
  replies.push({ code: 0, stdout: '{"artifact":"p-1","comment":{"id":"c_1"}}', stderr: "" },
    { code: 1, stdout: '{"error":"t7 is not running: the comment is saved, not sent"}', stderr: "" });
  assert.deepEqual(await A.reply("c_1", "Again", true), { error: true, text: "Reply saved, not sent: t7 is not running: the comment is saved, not sent" });

  // The reply itself fails: nothing is sent and the error is thrown.
  calls.length = 0;
  replies.push({ code: 1, stdout: '{"error":"no comment c_x"}', stderr: "" });
  await assert.rejects(A.reply("c_x", "Hi", true), { message: "no comment c_x" });
  assert.equal(calls.length, 1);
});

test("Review live starts the server when it isn't answering, then opens the page", async () => {
  let pings = 0;
  const get = async () => { pings += 1; if (pings < 3) throw new Error("refused"); return { status: 200 }; };
  const hcCalls = [];
  const hc = async (args) => { hcCalls.push(args); return { code: 0, stdout: "", stderr: "" }; };
  const ran = [];
  const run = async (cmd, args) => { ran.push([cmd, ...args]); return { code: 0, stdout: "", stderr: "" }; };
  const url = await A.openReview(["p-1", "q-2"], { hc, run, get, platform: "macos" });
  assert.equal(url, "http://127.0.0.1:7501/review/p-1,q-2");
  assert.deepEqual(hcCalls, [["run", "--bg", "--no-parent", "--name", "artifact-serve", "--", "herdr-artifact", "serve"]]);
  assert.deepEqual(ran.at(-1), ["open", url]);
  // Already serving: no second server; Linux opens with xdg-open.
  hcCalls.length = 0; ran.length = 0;
  await A.openReview("p-1", { hc, run, get: async () => ({ status: 200 }), platform: "linux" });
  assert.deepEqual(hcCalls, []);
  assert.deepEqual(ran, [["xdg-open", "http://127.0.0.1:7501/review/p-1"]]);
  // A server that never answers says what to try.
  await assert.rejects(A.openReview("p-1", { hc, run, get: async () => ({ status: 500 }) }), /herdr-artifact serve/);
});

test("demo data has the CLI's shapes and shapes cleanly", () => {
  const list = Demo.list();
  assert.ok(list.length >= 3);
  for (const a of list) {
    const v = A.artifactView(Demo.show(a.id), Demo.agents());
    assert.equal(v.id, a.id);
    assert.equal(v.openCount, a.open_comments);
    assert.equal(v.versions[0].n, a.version);
  }
  assert.throws(() => Demo.show("nope"), /no artifact/);
});

test("an answer for an artifact the person has left is not shown", () => {
  const looking = new A.Looking();
  looking.at("pricing-1");
  assert.equal(looking.stillAt("pricing-1"), true);
  looking.at(null);
  assert.equal(looking.stillAt("pricing-1"), false, "they went back to the library");
  looking.at("copy-2");
  assert.equal(looking.stillAt("pricing-1"), false, "they opened another artifact");
  assert.equal(looking.stillAt("copy-2"), true);
});

test("a draft stays with the artifact it was written for", () => {
  const drafts = new A.Drafts();
  assert.equal(drafts.move(null, "pricing-1", ""), "");
  assert.equal(drafts.move("pricing-1", null, "Name the limit"), "", "the library has no draft");
  assert.equal(drafts.move(null, "copy-2", ""), "", "another artifact does not get it");
  assert.equal(drafts.move("copy-2", "pricing-1", "Too long"), "Name the limit");
  assert.equal(drafts.move("pricing-1", "copy-2", "  "), "Too long", "an emptied draft is forgotten");
  assert.equal(drafts.move("copy-2", "pricing-1", "Too long"), "");
});

test("a finished save clears only the text that was saved", () => {
  assert.equal(A.untouched("Name the limit  ", "Name the limit"), true);
  assert.equal(A.untouched("Name the limit, and the price", "Name the limit"), false, "they kept typing");
  const drafts = new A.Drafts();
  drafts.move("pricing-1", "copy-2", "Name the limit");
  drafts.forget("pricing-1", "Name the limit");
  assert.equal(drafts.move("copy-2", "pricing-1", ""), "", "the saved draft does not come back");
  drafts.move("pricing-1", "copy-2", "Something newer");
  drafts.forget("pricing-1", "Name the limit");
  assert.equal(drafts.move("copy-2", "pricing-1", ""), "Something newer", "a newer draft is kept");
});
