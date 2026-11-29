import test from "node:test";
import assert from "node:assert/strict";
import google, { parse } from "../mods/usage-limits/providers/google.js";
import { barModel, cardModel } from "../mods/usage-limits/lib/view.js";
import { effectivePrefs } from "../mods/usage-limits/lib/prefs.js";

const NOW = 1795937600; // 2026-11-29T07:33:20Z

const SAMPLE_PAYLOAD = JSON.stringify({
  conversation_id: "",
  status: "SUCCESS",
  response: "Gemini Models\tWeekly Limit Remaining\t99%\t2026-12-06T07:27:10Z\n",
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Gemini Models",
          buckets: [
            {
              id: "gemini-weekly",
              name: "Weekly Limit Remaining",
              window: "weekly",
              remaining_fraction: 0.989983320236206,
              reset_time: "2026-12-06T07:27:10Z",
            },
            {
              id: "gemini-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remaining_fraction: 0.9799333214759827,
              reset_time: "2026-11-29T12:27:10Z",
            },
          ],
        },
        {
          name: "Claude and GPT models",
          buckets: [
            {
              id: "3p-weekly",
              name: "Weekly Limit Remaining",
              window: "weekly",
              remaining_fraction: 1,
              reset_time: "1970-01-01T00:00:00Z",
            },
            {
              id: "3p-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remaining_fraction: 0.75,
              reset_time: "2026-11-29T12:27:10Z",
            },
          ],
        },
      ],
    },
  },
});

test("google provider parses Gemini and Claude & GPT buckets with 5h before weekly", () => {
  const report = parse(SAMPLE_PAYLOAD, NOW);
  assert.equal(report.status, "ok");
  assert.equal(report.source, "agy CLI");
  assert.equal(report.windows.length, 4);

  assert.deepEqual(
    report.windows.map((w) => ({ id: w.id, short: w.short, long: w.long, percent: w.percent })),
    [
      { id: "gemini-5h", short: "5h", long: "Gemini · 5-hour", percent: 2 },
      { id: "gemini-weekly", short: "wk", long: "Gemini · Weekly", percent: 1 },
      { id: "3p-5h", short: "3P 5h", long: "Claude & GPT · 5-hour", percent: 25 },
      { id: "3p-weekly", short: "3P wk", long: "Claude & GPT · Weekly", percent: 0 },
    ],
  );

  // Epoch-zero reset time (unused bucket) becomes null, valid timestamps become epoch seconds.
  assert.equal(report.windows[3].resetsAt, null);
  assert.equal(report.windows[0].resetsAt, Math.floor(Date.parse("2026-11-29T12:27:10Z") / 1000));
  assert.equal(report.windows[0].durationSec, 5 * 3600);
  assert.equal(report.windows[1].durationSec, 7 * 24 * 3600);
});

test("google provider handles noisy prefix lines before JSON payload", () => {
  const report = parse(`some cli banner\n${SAMPLE_PAYLOAD}\n`, NOW);
  assert.equal(report.status, "ok");
  assert.equal(report.windows.length, 4);
});

test("google provider returns error on non-SUCCESS status or empty output", () => {
  const empty = parse("", NOW);
  assert.equal(empty.status, "error");

  const failed = parse(JSON.stringify({ status: "ERROR", error: "not logged in" }), NOW);
  assert.equal(failed.status, "error");
  assert.equal(failed.message, "not logged in");
});

test("google provider returns unavailable when groups are empty", () => {
  const report = parse(JSON.stringify({ status: "SUCCESS", command: { name: "usage", data: { groups: [] } } }), NOW);
  assert.equal(report.status, "unavailable");
});

test("google provider renders cleanly in barModel and cardModel", () => {
  const report = parse(SAMPLE_PAYLOAD, NOW);
  const states = { google: { report, lastGood: report, installed: true } };
  const prefs = effectivePrefs(null, null);

  const bar = barModel(states, prefs, NOW, [google]);
  assert.equal(bar.empty, false);
  assert.equal(bar.groups.length, 1);
  assert.equal(bar.groups[0].providerId, "google");
  assert.deepEqual(
    bar.groups[0].segments.map((s) => `${s.short}:${s.text}`),
    ["5h:2%", "wk:1%", "3P 5h:25%", "3P wk:0%"],
  );

  const card = cardModel(states, NOW, [google], prefs);
  assert.equal(card.groups.length, 1);
  assert.equal(card.groups[0].rows.length, 4);
  assert.equal(card.groups[0].rows[3].percent, "0%");
  assert.equal(card.groups[0].rows[3].left, "");
});
