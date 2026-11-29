// DeepSeek's account balance: the /user/balance reply, checked so a shape change
// shows as no balance rather than a wrong one. Amounts stay strings as the API sends
// them (two decimals); only numeric totals are accepted.

const SYMBOL = { USD: "$", CNY: "¥", EUR: "€", GBP: "£", JPY: "¥" };
const isStr = (v) => typeof v === "string";

// Balance: { available, infos: [{ currency, total }], observedAt (epoch s) } | null
export function parseBalance(text, now) {
  let d;
  try {
    d = JSON.parse(String(text ?? ""));
  } catch {
    return null;
  }
  if (typeof d?.is_available !== "boolean" || !Array.isArray(d.balance_infos)) return null;
  const infos = [];
  for (const i of d.balance_infos) {
    const currency = isStr(i?.currency) ? i.currency.toUpperCase() : null;
    const total = i?.total_balance;
    if (!currency || !isStr(total) || !Number.isFinite(Number(total))) continue;
    infos.push({ currency, total });
  }
  if (!infos.length) return null;
  return { available: d.is_available, infos, observedAt: now };
}

const money = (i) => (SYMBOL[i.currency] ? `${SYMBOL[i.currency]}${i.total}` : `${i.currency} ${i.total}`);

// USD first when both are held: it's the one the person watches. Others keep their order.
const ordered = (b) => [...b.infos].sort((a, c) => Number(c.currency === "USD") - Number(a.currency === "USD"));

// The one number for the bar.
export function balanceShort(balance) {
  return balance?.infos?.length ? money(ordered(balance)[0]) : null;
}

// Every currency, for the panel and its tooltip.
export function balanceText(balance) {
  return balance?.infos?.length ? ordered(balance).map(money).join(" · ") : null;
}
