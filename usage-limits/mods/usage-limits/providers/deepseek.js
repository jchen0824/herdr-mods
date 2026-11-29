// DeepSeek: its API account balance (remaining credit) only. Tokens spent through
// OpenCode are counted by the OpenCode provider, not here.
import { parseBalance } from "../lib/balance.js";
import { balanceReport, errorReport } from "../lib/report.js";

const SOURCE = "DeepSeek API";

export function parse(text, now) {
  const balance = parseBalance(text, now);
  return balance ? balanceReport(SOURCE, now, balance) : errorReport(SOURCE, "No balance from DeepSeek", now);
}

export default {
  id: "deepseek",
  name: "DeepSeek",
  icon: "mods/usage-limits/icons/deepseek.svg",
  kind: "balance",
  tint: true, // a one-color glyph: drawn in the text color, as Herdr does for its own
  defaultOnBar: true, // the cost line the person asked for: shown even when a limits provider answers
  helper: "helpers/deepseek-balance.sh",
  parse,
};
