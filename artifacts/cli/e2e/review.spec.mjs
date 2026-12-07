import { spawn, execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";

const BINARY = resolve(fileURLToPath(new URL("../target/debug/herdr-artifact", import.meta.url)));
const TERMINAL = "t7";
const OTHER = "t8";
const PIN = 24;

const scratch = mkdtempSync(join(tmpdir(), "herdr-artifact-e2e-"));
const hcLog = join(scratch, "hc.log");
const hc = join(scratch, "fake-hc");
const slow = join(scratch, "slow-agent");
const env = { ...process.env, HERDR_ARTIFACTS_HOME: join(scratch, "store"), HERDR_ARTIFACT_HC: hc, HC_TERMINAL_ID: TERMINAL };
let server, devServer, review, fileId, liveId;

const cli = (...args) => JSON.parse(execFileSync(BINARY, [...args, "--json"], { env, encoding: "utf8" }));
const page1 = (version) => `<!doctype html><html><body style="margin:0;font:16px sans-serif">
<h1 id="title" style="margin:40px">Pricing ${version}</h1>
<button id="buy" style="margin:40px;padding:20px" onclick="this.textContent='clicked'">Buy</button>
<a id="next" href="next.html" style="display:block;margin:40px">Next page</a>
</body></html>`;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  writeFileSync(hc, `#!/bin/sh
if [ "$1" = ls ]; then echo '{"terminals":[{"address":"${TERMINAL}","status":"idle"},{"address":"${OTHER}","name":"docs","status":"idle"},{"address":"t-shell"}]}'; exit 0; fi
if [ -f '${slow}' ]; then sleep 4; fi
printf '%s\\n' "$@" >> '${hcLog}'
`);
  chmodSync(hc, 0o755);

  devServer = createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(`<!doctype html><html><body style="margin:0"><h2 id="live" style="margin:40px">Live page at ${req.url}</h2></body></html>`);
  });
  await new Promise((done) => devServer.listen(0, "127.0.0.1", done));

  writeFileSync(join(scratch, "pricing.html"), page1("one"));
  writeFileSync(join(scratch, "next.html"), '<!doctype html><html><body style="margin:0"><h1 id="title" style="margin:40px 40px 40px 300px">Next</h1></body></html>');
  fileId = cli("publish", join(scratch, "pricing.html"), "--title", "Pricing file").id;
  liveId = cli("publish", "--url", `http://127.0.0.1:${devServer.address().port}/live`, "--title", "Live app").id;

  server = spawn(BINARY, ["serve", "--port", "0", "--json"], { env, stdio: ["ignore", "pipe", "inherit"] });
  const [first] = await createInterface({ input: server.stdout })[Symbol.asyncIterator]().next().then((r) => [r.value]);
  review = JSON.parse(first).url;
});

test.afterAll(async () => {
  server?.kill();
  await new Promise((done) => (devServer ? devServer.close(done) : done()));
  rmSync(scratch, { recursive: true, force: true });
});

async function openReview(page, ids) {
  await page.goto(`${review}/review/${ids.join(",")}`);
  const frames = page.locator(".board iframe");
  await expect(frames).toHaveCount(ids.length);
  for (let i = 0; i < ids.length; i++) await expect(page.frameLocator(".board iframe").nth(i).locator("herdr-review-layer")).toBeAttached();
}

async function pinTarget(page, frameIndex, selector, at = { x: 10, y: 10 }) {
  const frame = page.frameLocator(".board iframe").nth(frameIndex);
  const target = frame.locator(selector);
  const box = await target.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top }; });
  await target.click({ position: at });
  return { frame, point: { x: box.left + at.x, y: box.top + at.y } };
}

const underPin = (frame, point) =>
  frame.locator("body").evaluate((_, p) => document.elementFromPoint(p.x + p.half, p.y - p.half)?.localName, { ...point, half: PIN / 2 });

async function expectPin(frame, point) {
  await expect.poll(() => underPin(frame, point)).toBe("herdr-review-layer");
}

async function saveComment(page, text, recipient) {
  const composer = page.locator(".composer");
  await expect(composer).toBeVisible();
  await composer.locator("textarea").fill(text);
  await composer.getByRole("radio", { name: recipient }).click();
  await composer.getByRole("button", { name: "Send", exact: true }).click();
  await expect(composer).toHaveCount(0);
}

test("the review page frames one artifact on another origin", async ({ page }) => {
  await openReview(page, [fileId]);
  const src = await page.locator(".board iframe").getAttribute("src");
  expect(new URL(src).origin).not.toBe(new URL(page.url()).origin);
  expect(src).toContain(`/a/${fileId}/v1/pricing.html`);
});

test("a click in Comment mode opens the box, and a note adds a thread and a pin", async ({ page }) => {
  await openReview(page, [fileId]);
  await expect(page.locator('.seg.mode [data-v="comment"]')).toHaveAttribute("aria-checked", "true");
  const { frame, point } = await pinTarget(page, 0, "#title");
  expect(await underPin(frame, point)).not.toBe("herdr-review-layer");
  await saveComment(page, "Name the plan", "Note");
  await expect(page.locator(".thread")).toHaveCount(1);
  await expect(page.locator(".thread").first()).toContainText("Name the plan");
  await expect(page.locator(".thread").first()).toContainText("note");
  await expectPin(frame, point);
  expect(existsSync(hcLog)).toBe(false);
});

test("send to agent types the comment into the agent's terminal", async ({ page }) => {
  await openReview(page, [fileId]);
  await pinTarget(page, 0, "#buy");
  await saveComment(page, "Make the button say Book a demo", `Send to agent ${TERMINAL}`);
  await expect(page.locator("#foot")).toHaveText(`Sent to agent ${TERMINAL}.`);
  await expect.poll(() => (existsSync(hcLog) ? readFileSync(hcLog, "utf8") : "")).toContain("Make the button say Book a demo");
  expect(readFileSync(hcLog, "utf8")).toMatch(new RegExp(`^send\\n${TERMINAL}\\n`));
});

test("c switches to Use page, and a click reaches the page's own handler", async ({ page }) => {
  await openReview(page, [fileId]);
  await page.locator("#bar .title").click();
  await page.keyboard.press("c");
  await expect(page.locator('.seg.mode [data-v="page"]')).toHaveAttribute("aria-checked", "true");
  const frame = page.frameLocator(".board iframe").first();
  await frame.locator("#buy").click();
  await expect(frame.locator("#buy")).toHaveText("clicked");
  await expect(page.locator(".composer")).toHaveCount(0);
});

test("a URL artifact loads through the proxy and takes a pin", async ({ page }) => {
  await openReview(page, [liveId]);
  const src = await page.locator(".board iframe").getAttribute("src");
  expect(new URL(src).port).not.toBe(String(devServer.address().port));
  expect(new URL(src).pathname).toBe("/live");
  const { frame, point } = await pinTarget(page, 0, "#live");
  await expect(frame.locator("#live")).toHaveText("Live page at /live");
  await saveComment(page, "Bigger heading", "Note");
  await expect(page.locator(".thread")).toHaveCount(1);
  await expectPin(frame, point);
});

test("two artifacts side by side, with the drawer grouped by artifact", async ({ page }) => {
  await openReview(page, [fileId, liveId]);
  await expect(page.locator(".board")).toHaveCount(2);
  await expect(page.locator("#panel .group .gname")).toHaveText(["Pricing file", "Live app"]);
  await page.getByRole("button", { name: "All" }).click();
  await expect(page.locator(".thread")).toHaveCount(3);
});

test("a comment made with the CLI's --pin shows a pin on the page", async ({ page }) => {
  const { comment } = cli("comment", fileId, "Pinned from the CLI", "--pin", "0.5,0.6");
  await openReview(page, [fileId]);
  await expect(page.locator(".thread").filter({ hasText: "Pinned from the CLI" })).toHaveCount(1);
  const frame = page.frameLocator(".board iframe").first();
  const point = await frame.locator("body").evaluate((_, a) => ({
    x: a.x * document.documentElement.scrollWidth - window.scrollX,
    y: a.y * document.documentElement.scrollHeight - window.scrollY,
  }), comment.anchor);
  await expectPin(frame, point);
});

test("a page the artifact links to takes comments after following the link", async ({ page }) => {
  await openReview(page, [fileId]);
  await page.locator("#bar .title").click();
  await page.keyboard.press("c");
  const frame = page.frameLocator(".board iframe").first();
  await frame.locator("#next").click();
  await expect(frame.locator("#title")).toHaveText("Next");
  await expect(frame.locator("herdr-review-layer")).toBeAttached();
  await page.locator("#bar .title").click();
  await page.keyboard.press("c");
  await expect(page.locator('.seg.mode [data-v="comment"]')).toHaveAttribute("aria-checked", "true");
  await frame.locator("#title").click();
  await expect(page.locator(".composer")).toBeVisible();
});

async function toggleMode(page) {
  await page.locator("#bar .title").click();
  await page.keyboard.press("c");
}

async function followLink(page) {
  await toggleMode(page);
  const frame = page.frameLocator(".board iframe").first();
  await frame.locator("#next").click();
  await expect(frame.locator("#title")).toHaveText("Next");
  await expect(frame.locator("herdr-review-layer")).toBeAttached();
  await toggleMode(page);
  await expect(page.locator('.seg.mode [data-v="comment"]')).toHaveAttribute("aria-checked", "true");
}

const pointOf = (frame, anchor) =>
  frame.locator("body").evaluate((_, a) => {
    const r = document.querySelector(a.selector).getBoundingClientRect();
    return { x: r.left + a.x * r.width, y: r.top + a.y * r.height };
  }, anchor);

const commentNamed = (body) => cli("show", fileId).comments.find((c) => c.body === body);

test("a comment on a linked page shows there, not on the entry page, and its thread opens that page", async ({ page }) => {
  await openReview(page, [fileId]);
  await followLink(page);
  await pinTarget(page, 0, "#title", { x: 200, y: 10 });
  await saveComment(page, "On the next page", "Note");
  const anchor = commentNamed("On the next page").anchor;
  expect(anchor.page).toBe("next.html");

  await openReview(page, [fileId]);
  const frame = page.frameLocator(".board iframe").first();
  await expect(frame.locator("#title")).toContainText("Pricing");
  const thread = page.locator(".thread").filter({ hasText: "On the next page" });
  await expect(thread.locator(".chip.page")).toHaveText("next.html");
  await page.waitForTimeout(300);
  expect(await underPin(frame, await pointOf(frame, anchor))).not.toBe("herdr-review-layer");

  await thread.click();
  await expect(frame.locator("#title")).toHaveText("Next");
  await expectPin(frame, await pointOf(frame, anchor));
  await expect(thread.locator(".chip.page")).toHaveCount(0);
});

test("two pages with the same selector keep their pins apart", async ({ page }) => {
  const entry = commentNamed("Name the plan").anchor;
  const next = commentNamed("On the next page").anchor;
  expect([entry.selector, next.selector]).toEqual(["#title", "#title"]);

  await openReview(page, [fileId]);
  const frame = page.frameLocator(".board iframe").first();
  await expectPin(frame, await pointOf(frame, entry));
  await page.waitForTimeout(300);
  expect(await underPin(frame, await pointOf(frame, next))).not.toBe("herdr-review-layer");

  await page.locator(".thread").filter({ hasText: "On the next page" }).click();
  await expect(frame.locator("#title")).toHaveText("Next");
  await expectPin(frame, await pointOf(frame, next));
  expect(await underPin(frame, await pointOf(frame, entry))).not.toBe("herdr-review-layer");
});

test("a new version published from the CLI shows without a reload", async ({ page }) => {
  await openReview(page, [fileId]);
  const frame = page.frameLocator(".board iframe").first();
  await expect(frame.locator("#title")).toHaveText("Pricing one");
  writeFileSync(join(scratch, "pricing.html"), page1("two"));
  expect(cli("publish", join(scratch, "pricing.html"), "-m", "Second").version).toBe(2);
  await expect(frame.locator("#title")).toHaveText("Pricing two");
  await expect(page.locator(".board .strip .meta")).toContainText("v2");
  await expect(page.locator("#foot")).toContainText("v2 was published");
});

test("a comment on its way to a slow agent says it is being sent, not that it is a note", async ({ page }) => {
  await openReview(page, [fileId]);
  await pinTarget(page, 0, "#buy");
  writeFileSync(slow, "");
  try {
    await saveComment(page, "Slow delivery check", `Send to agent ${TERMINAL}`);
    await expect(page.locator("#foot")).toHaveText(`Sending to agent ${TERMINAL}…`);
    const thread = page.locator(".thread", { hasText: "Slow delivery check" });
    await expect(thread).toContainText(`Sending to agent ${TERMINAL}…`);
    await expect(thread).not.toContainText("note");
    await pinTarget(page, 0, "#buy");
    await saveComment(page, "A quick note meanwhile", "Note");
    await expect(page.locator(".thread", { hasText: "A quick note meanwhile" })).toContainText("note");
    await expect(thread).toContainText(`Sending to agent ${TERMINAL}…`);
    await expect(page.locator("#foot")).toHaveText(`Sent to agent ${TERMINAL}.`, { timeout: 15000 });
    await expect(thread).not.toContainText("Sending");
  } finally { rmSync(slow, { force: true }); }
});

test("the list page names every artifact and opens one for review", async ({ page }) => {
  await page.goto(review);
  const rows = page.locator("#list .item");
  await expect(rows).toHaveCount(2);
  await expect(page.locator("#count")).toHaveText("2 artifacts");
  const file = page.locator(`.item[data-id="${fileId}"]`);
  await expect(file.locator(".title")).toContainText("Pricing file");
  await expect(file.locator(".by")).toHaveText(`Agent ${TERMINAL}`);
  await page.locator("#search").fill("live app");
  await expect(rows).toHaveCount(1);
  await page.locator("#search").fill("");
  await file.locator("a.open").click();
  await expect(page).toHaveURL(`${review}/review/${fileId}`);
});

test("ticking two artifacts on the list page offers them side by side", async ({ page }) => {
  await page.goto(review);
  await expect(page.locator("#chosen")).toBeHidden();
  for (const id of [fileId, liveId]) await page.locator(`.item[data-id="${id}"] input`).check();
  await expect(page.locator("#chosen-count")).toHaveText("2 selected");
  const tick = page.locator(`.item[data-id="${fileId}"] input`);
  await tick.focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#chosen-count")).toHaveText("1 selected");
  await expect(tick).toBeFocused();
  await page.keyboard.press("Space");
  await expect(page.locator("#chosen-count")).toHaveText("2 selected");
  await page.getByRole("link", { name: "Review side by side" }).click();
  await expect(page.locator(".board iframe")).toHaveCount(2);
});

test("the list page explains publishing when nothing is published, and drops ticking on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(review);
  await expect(page.locator("#list .item")).toHaveCount(2);
  await expect(page.locator(".pick").first()).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.route("**/api/artifacts", (route) => route.fulfill({ json: [] }));
  await expect(page.locator("#empty")).toContainText("herdr-artifact publish --url");
  await expect(page.locator("#list")).toBeHidden();
});

test("the comment box says why a comment cannot be sent, and Comment mode stops text selection", async ({ page }) => {
  const byHand = execFileSync(BINARY, ["publish", join(scratch, "next.html"), "--title", "By hand", "--json"],
    { env: { ...env, HC_TERMINAL_ID: "" }, encoding: "utf8" });
  await openReview(page, [JSON.parse(byHand).id]);
  const frame = page.frameLocator(".board iframe").first();
  expect(await frame.locator("#title").evaluate((el) => getComputedStyle(el).userSelect)).toBe("none");
  await frame.locator("#title").click({ position: { x: 10, y: 10 } });
  await expect(page.locator(".composer")).toContainText("Published by a person: nobody to send to");
  await page.keyboard.press("Escape");
});

for (const [terminal, reason] of [["t-gone", "its terminal was not found"], ["t-shell", "no agent runs in its terminal"]]) {
  test(`the comment box and strip say "${reason}"`, async ({ page }) => {
    const file = join(scratch, `${terminal}.html`);
    writeFileSync(file, page1(terminal));
    const out = execFileSync(BINARY, ["publish", file, "--title", `From ${terminal}`, "--json"],
      { env: { ...env, HC_TERMINAL_ID: terminal }, encoding: "utf8" });
    await openReview(page, [JSON.parse(out).id]);
    await expect(page.locator(".strip .meta")).toContainText(`agent ${terminal} (${reason})`);
    await page.frameLocator(".board iframe").first().locator("#title").click({ position: { x: 10, y: 10 } });
    await expect(page.locator(".composer .why")).toHaveText(`Cannot send: ${reason}`);
    await expect(page.locator('.composer [role="radio"]').nth(1)).toBeDisabled();
    await page.keyboard.press("Escape");
  });
}

test("picking another agent in the comment box sends the comment to that terminal, and the strip names it", async ({ page }) => {
  await openReview(page, [fileId]);
  await expect(page.locator(".board .strip .meta")).toContainText(`agent ${TERMINAL}`);
  await pinTarget(page, 0, "#buy");
  const composer = page.locator(".composer");
  const picker = composer.getByLabel("Agent for comments");
  await expect(picker.locator("option")).toHaveText([`${TERMINAL} (idle)`, `${OTHER} · docs (idle)`]);
  await expect(picker).toHaveValue(TERMINAL);
  await picker.selectOption(OTHER);
  await expect(composer.getByRole("radio", { name: `Send to agent ${OTHER}` })).toHaveAttribute("aria-checked", "true");
  await composer.locator("textarea").fill("Use the docs voice");
  await composer.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator("#foot")).toHaveText(`Sent to agent ${OTHER}.`);
  await expect.poll(() => readFileSync(hcLog, "utf8")).toMatch(new RegExp(`send\\n${OTHER}\\n\\[Herdr artifact\\][^]*Use the docs voice`));
  await expect(page.locator(".board .strip .meta")).toContainText(`agent ${OTHER} (idle)`);
  expect(cli("show", fileId).recipient).toBe(OTHER);
  await page.goto(review);
  await expect(page.locator(`.item[data-id="${fileId}"] .by`)).toHaveText(`Agent ${OTHER}`);
});

test("with no agent running, the comment box says so and still saves a note on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/agents", (route) => route.fulfill({ json: [] }));
  await page.route(`**/api/artifacts/${fileId}`, async (route) => {
    const json = await (await route.fetch()).json();
    route.fulfill({ json: { ...json, agent: { terminal: OTHER, state: "gone" } } });
  });
  await openReview(page, [fileId]);
  await pinTarget(page, 0, "#buy");
  const composer = page.locator(".composer");
  await expect(composer.getByRole("radio", { name: "Send to agent" })).toBeDisabled();
  await expect(composer.locator(".why")).toHaveText("Cannot send: its terminal was not found");
  await expect(composer.getByLabel("Agent for comments")).toBeDisabled();
  await expect(composer.getByLabel("Agent for comments")).toHaveText("No agent is running");
  const box = await composer.boundingBox();
  expect(box.x >= 0 && box.x + box.width <= 390).toBe(true);
  await saveComment(page, "A note while nobody runs", "Note");
  await expect(page.locator(".thread", { hasText: "A note while nobody runs" })).toContainText("note");
});

const sends = () => readFileSync(hcLog, "utf8").split(/^send\n/m).filter(Boolean).map((s) => s.split("\n")[0] + " " + s);

test("Send pressed while a newly picked agent is still being assigned reaches that agent, not the old one", async ({ page }) => {
  cli("assign", fileId, TERMINAL);
  await page.route("**/api/artifacts/*/agent", async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
  await openReview(page, [fileId]);
  await pinTarget(page, 0, "#buy");
  const composer = page.locator(".composer");
  await composer.locator("textarea").fill("Picked just before sending");
  await composer.getByLabel("Agent for comments").selectOption(OTHER);
  await composer.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator("#foot")).toHaveText(`Sent to agent ${OTHER}.`);
  const to = sends().filter((s) => s.includes("Picked just before sending")).map((s) => s.split(" ")[0]);
  expect(to).toEqual([OTHER]);
});

test("Send pressed while an assignment fails sends nothing and keeps the comment", async ({ page }) => {
  cli("assign", fileId, TERMINAL);
  await page.route("**/api/artifacts/*/agent", async (route) => {
    await new Promise((r) => setTimeout(r, 1000));
    await route.fulfill({ status: 400, json: { error: "t8 is not running an agent now" } });
  });
  await openReview(page, [fileId]);
  await pinTarget(page, 0, "#buy");
  const composer = page.locator(".composer");
  await composer.locator("textarea").fill("Must not reach the old agent");
  await composer.getByLabel("Agent for comments").selectOption(OTHER);
  await composer.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator("#foot")).toContainText("Not sent: the agent was not changed: t8 is not running an agent now");
  await expect(composer.locator("textarea")).toHaveValue("Must not reach the old agent");
  expect(readFileSync(hcLog, "utf8")).not.toContain("Must not reach the old agent");
  expect(cli("show", fileId).comments.some((c) => c.body === "Must not reach the old agent")).toBe(false);
});

async function pickWhileSlow(page, delay) {
  const posted = [];
  await page.route("**/api/artifacts/*/agent", async (route) => {
    posted.push(route.request().postDataJSON().terminal);
    await new Promise((r) => setTimeout(r, delay));
    await route.continue();
  });
  await openReview(page, [fileId]);
  await pinTarget(page, 0, "#buy");
  return posted;
}

test("while an agent is being assigned, the menu and Note/Send are locked, so the picked agent is the recipient", async ({ page }) => {
  cli("assign", fileId, TERMINAL);
  const posted = await pickWhileSlow(page, 1500);
  const composer = page.locator(".composer");
  const picker = composer.getByLabel("Agent for comments");
  await picker.selectOption(OTHER);
  await expect(picker).toBeDisabled();
  await expect(composer.getByRole("radio")).toHaveCount(2);
  for (const radio of await composer.getByRole("radio").all()) await expect(radio).toBeDisabled();
  await expect(composer.locator(".why")).toHaveText(`Assigning ${OTHER}…`);
  await picker.evaluate((el, t) => { el.disabled = false; el.value = t; el.dispatchEvent(new Event("change")); }, TERMINAL);
  await expect(picker).toBeEnabled();
  await expect(picker).toHaveValue(OTHER);
  await expect(composer.getByRole("radio", { name: `Send to agent ${OTHER}` })).toHaveAttribute("aria-checked", "true");
  expect(posted).toEqual([OTHER]);
  expect(cli("show", fileId).recipient).toBe(OTHER);
});

test("a Note chosen after an assignment finishes stays a note", async ({ page }) => {
  cli("assign", fileId, TERMINAL);
  await pickWhileSlow(page, 1000);
  const composer = page.locator(".composer");
  await composer.locator("textarea").fill("Keep this one as a note");
  await composer.getByLabel("Agent for comments").selectOption(OTHER);
  await expect(composer.getByRole("radio", { name: "Note" })).toBeDisabled();
  await expect(composer.getByRole("radio", { name: "Note" })).toBeEnabled();
  await composer.getByRole("radio", { name: "Note" }).click();
  await composer.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.locator("#foot")).toHaveText("Note saved.");
  expect(readFileSync(hcLog, "utf8")).not.toContain("Keep this one as a note");
  expect(cli("show", fileId).comments.find((c) => c.body === "Keep this one as a note").sent_to_agent).toBe(false);
});
