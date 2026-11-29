// Google AI subscription (via Antigravity CLI): `agy -p /usage --output-format json`
// (helpers/google-usage.sh). The CLI authenticates itself; nothing here sees a token.
import { makeWindow, okReport, errorReport, unavailableReport, toEpoch, jsonLines } from "../lib/report.js";

const SOURCE = "agy CLI";
const HOUR = 3600;
const WEEK = 7 * 24 * HOUR;

const WINDOW_SPEC = {
  "5h": { short: "5h", long: "5-hour", durationSec: 5 * HOUR, order: 0 },
  weekly: { short: "wk", long: "Weekly", durationSec: WEEK, order: 1 },
  daily: { short: "1d", long: "Daily", durationSec: 24 * HOUR, order: 1 },
};

function groupMeta(groupName) {
  const name = String(groupName ?? "").trim();
  if (!name) return { shortPrefix: null, longPrefix: null };
  if (/^gemini\b/i.test(name)) return { shortPrefix: null, longPrefix: "Gemini" };
  if (/claude.*gpt/i.test(name)) return { shortPrefix: "3P", longPrefix: "Claude & GPT" };
  const clean = name.replace(/\s+models$/i, "").trim();
  return { shortPrefix: clean, longPrefix: clean };
}

function windowFromBucket(bucket, meta) {
  if (bucket?.remaining_fraction == null) return null;
  const remaining = Number(bucket.remaining_fraction);
  if (!Number.isFinite(remaining)) return null;
  const percent = Math.min(100, Math.max(0, (1 - remaining) * 100));

  const key = String(bucket.window ?? "").toLowerCase();
  const spec = WINDOW_SPEC[key] ?? {
    short: bucket.window || bucket.id || "limit",
    long: bucket.name || bucket.window || bucket.id || "Limit",
    durationSec: null,
    order: 2,
  };

  const rawReset = toEpoch(bucket.reset_time);
  const resetsAt = rawReset != null && rawReset > 0 ? rawReset : null;

  const short = meta.shortPrefix ? `${meta.shortPrefix} ${spec.short}` : spec.short;
  const long = meta.longPrefix ? `${meta.longPrefix} · ${spec.long}` : spec.long;
  const id = String(bucket.id || `${meta.longPrefix || "google"}:${spec.short}`);

  return {
    order: spec.order,
    window: makeWindow({ id, short, long, percent, resetsAt, durationSec: spec.durationSec }),
  };
}

function parsePayload(text) {
  const trimmed = String(text ?? "").trim();
  if (trimmed.startsWith("{")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      // fall through to line-by-line scan
    }
  }
  const lines = jsonLines(text);
  return lines.find((m) => m.command?.name === "usage") ?? lines[lines.length - 1] ?? null;
}

export function parse(text, now) {
  const msg = parsePayload(text);
  if (!msg) return errorReport(SOURCE, "No reply from the agy CLI", now);
  if (msg.status && msg.status !== "SUCCESS") {
    return errorReport(SOURCE, String(msg.error ?? msg.message ?? `agy CLI returned ${msg.status}`), now);
  }
  const groups = msg.command?.data?.groups;
  if (!Array.isArray(groups) || groups.length === 0) {
    return unavailableReport(SOURCE, "No subscription limits", now);
  }

  const windows = [];
  for (const g of groups) {
    if (!g || !Array.isArray(g.buckets)) continue;
    const meta = groupMeta(g.name);
    const entries = g.buckets
      .map((b) => windowFromBucket(b, meta))
      .filter(Boolean)
      .sort((a, b) => a.order - b.order);
    for (const e of entries) windows.push(e.window);
  }

  if (windows.length === 0) return unavailableReport(SOURCE, "No subscription limits", now);
  return okReport(SOURCE, now, windows, msg.command?.data?.plan ?? null);
}

export default {
  id: "google",
  name: "Google AI",
  icon: "icons/antigravity.svg",
  helper: "helpers/google-usage.sh",
  timeout: 45 * 1000,
  parse,
};
