import { test, expect } from "@playwright/test";

// Synthetic only. gtag/fbq are local recorders, every non-local request is
// aborted and counted, the clipboard is a local mock and the mailto draft is
// captured from the navigation request and never opened. Nothing reaches
// analytics, ads, a provider or a mail client.
async function isolate(page) {
  const offsite = [];
  const posts = [];
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => { offsite.push(route.request().url()); return route.abort(); });
  page.on("request", (request) => { if (request.method() === "POST") posts.push(request.url()); });
  await page.addInitScript(() => {
    window.__sinks = [];
    window.gtag = (...args) => window.__sinks.push(["gtag", ...args]);
    window.fbq = (...args) => window.__sinks.push(["fbq", ...args]);
    window.__clips = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { window.__clips.push(text); } } });
  });
  return { offsite, posts };
}

// The layout's Google Fonts stylesheet (pre-existing; self-hosting is PR #10)
// is aborted like everything else; any other off-site request fails the test.
const unexpectedOffsite = ({ offsite }) => offsite.filter((url) => !/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url));

// --- ROI calculator: roi_calc_complete must count deliberate use once ------
const roiCounts = (page) => page.evaluate(() => {
  const layer = (window.dataLayer || []).filter((entry) => entry.event === "roi_calc_complete");
  const sink = (name) => window.__sinks.filter((call) => call[0] === name && call[2] === "roi_calc_complete").length;
  return { dataLayer: layer.length, gtag: sink("gtag"), fbq: sink("fbq"), events: layer.map(({ first_interaction, calls_missed_per_week, avg_job_value, close_rate }) => ({ first_interaction, calls_missed_per_week, avg_job_value, close_rate })) };
});
const hydrated = (page, scope) => page.evaluate((selector) => {
  const input = document.querySelector(`${selector} [data-roi=baseline] input`);
  return !!input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
}, scope);

async function openCalculator(page, path, scope) {
  await page.clock.install();
  const network = await isolate(page);
  await page.goto(path);
  await expect.poll(() => hydrated(page, scope)).toBe(true);
  await page.getByRole("button", {name:"Explore a worked example"}).click();
  // Idle: ten seconds with no input, then the clock stays paused.
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 10_000);
  // Four labelled sliders since WH-ROI-01 (job value, calls, close rate, kept
  // after variable costs); these tests drive the first three by name.
  await expect(page.locator(`${scope} input[type=range]`)).toHaveCount(4);
  const slider = (name) => page.locator(scope).getByRole("slider", { name, exact: true });
  return { network, jobValue: slider("Average job value"), calls: slider("Calls missed per week"), closeRate: slider("Your close rate") };
}
// Let React commit and run its effect at the paused instant before time moves.
const settleRender = (page) => page.waitForTimeout(150);

for (const [path, scope] of [["/roi", "main"], ["/ai-receptionist#roi", "#roi"]]) {
  test(`ROI on ${path}: idle never fires, first deliberate keyboard change fires once after 900 ms, repeats never double count`, async ({ page }) => {
    const { network, calls, closeRate } = await openCalculator(page, path, scope);
    const idle = await roiCounts(page);
    console.log(`[roi ${path}] idle 10s:`, JSON.stringify(idle));
    expect.soft(idle.dataLayer, "events while idle").toBe(0);
    await page.clock.runFor(60_000);
    expect.soft((await roiCounts(page)).dataLayer, "events after 70s idle").toBe(0);

    await calls.focus();
    await page.keyboard.press("ArrowRight");
    await expect(calls).toHaveValue("11");
    await settleRender(page);
    await page.clock.runFor(899);
    expect.soft((await roiCounts(page)).dataLayer - idle.dataLayer, "new events 899 ms after the change").toBe(0);
    await page.clock.runFor(1);
    const first = await roiCounts(page);
    console.log(`[roi ${path}] after first keyboard change:`, JSON.stringify(first));
    expect.soft(first.dataLayer, "events after the first deliberate change").toBe(1);
    expect.soft(first.events.at(-1), "payload of the first deliberate change").toEqual({ first_interaction: true, calls_missed_per_week: 11, avg_job_value: 500, close_rate: 40 });

    for (const key of ["ArrowRight", "ArrowRight", "ArrowLeft"]) { await page.keyboard.press(key); await settleRender(page); await page.clock.runFor(2_000); }
    await closeRate.focus(); await page.keyboard.press("ArrowUp"); await settleRender(page); await page.clock.runFor(5_000);
    const repeated = await roiCounts(page);
    console.log(`[roi ${path}] after 4 more keyboard changes:`, JSON.stringify(repeated));
    expect(repeated.dataLayer, "events after repeated changes").toBe(1);
    expect(repeated.events.filter((event) => event.first_interaction === false), "events reported as not-first").toEqual([]);
    expect({ gtag: repeated.gtag, fbq: repeated.fbq }, "each local sink saw the same single event").toEqual({ gtag: 1, fbq: 1 });
    expect(unexpectedOffsite(network), "off-site requests other than the layout's font stylesheet").toEqual([]);
    expect(network.posts).toEqual([]);
  });

  test(`ROI on ${path}: rapid pointer and keyboard changes inside the debounce count once with the settled values`, async ({ page }) => {
    const { network, jobValue, calls } = await openCalculator(page, path, scope);
    const box = await jobValue.boundingBox();
    await jobValue.click({ position: { x: box.width * 0.75, y: box.height / 2 } });
    await settleRender(page);
    await page.clock.runFor(500);
    await calls.focus();
    for (let step = 0; step < 3; step += 1) { await page.keyboard.press("ArrowRight"); await settleRender(page); await page.clock.runFor(300); }
    await page.clock.runFor(900);
    const settled = await roiCounts(page);
    const values = { avg_job_value: Number(await jobValue.inputValue()), calls_missed_per_week: Number(await calls.inputValue()) };
    console.log(`[roi ${path}] after rapid pointer+keyboard changes:`, JSON.stringify(settled), JSON.stringify(values));
    expect.soft(values.avg_job_value, "pointer moved the job value").not.toBe(500);
    expect(settled.dataLayer, "events after one burst of changes").toBe(1);
    expect(settled.events[0]).toEqual({ first_interaction: true, ...values, close_rate: 40 });
    await page.clock.runFor(30_000);
    expect((await roiCounts(page)).dataLayer, "no late duplicate").toBe(1);
    expect(unexpectedOffsite(network), "off-site requests other than the layout's font stylesheet").toEqual([]);
    expect(network.posts).toEqual([]);
  });
}

// --- Draft controls: a blank name must never produce a draft or a brief ----
const BLANK_NAMES = ["", " ", "   ", "\t", "\u00a0", "\u3000", "\u200b"];
const VALID_NAMES = ["Synthetic Reviewer", "A", "Zoë Tremblay", "Jean-Luc O'Brien", "  Padded Reviewer  ", "王小明", "Test Person 2"];
const DRAFT_PATHS = ["/contact#project-enquiry", "/ai-receptionist#demo", "/missed-call-text-back#start", "/lp/ai-receptionist-google#lp-demo", "/lp/ai-receptionist-google?v=b#lp-demo", "/lp/ai-receptionist-meta#lp-demo", "/lp/ai-receptionist-meta?v=b#lp-demo"];

for (const path of DRAFT_PATHS) test(`seven blank names are refused and seven valid names draft on ${path}`, async ({ page }) => {
  const network = await isolate(page);
  const mailtos = [];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.enable");
  cdp.on("Page.frameRequestedNavigation", (event) => { if (event.url.startsWith("mailto:")) mailtos.push(event.url); });
  await page.goto(path);
  const form = page.getByRole("form", { name: "Project enquiry" });
  const name = form.getByLabel("Name", { exact: true });
  const submit = form.locator("button[type=submit]");
  await expect(submit).toBeEnabled();
  await form.getByLabel("Email", { exact: true }).fill("reviewer@example.com");
  const clips = () => page.evaluate(() => window.__clips.length);

  const run = async (value, index) => {
    const drafts = mailtos.length;
    const copies = await clips();
    await name.fill(value);
    if (index % 2) { await name.focus(); await page.keyboard.press("Enter"); } else { await submit.click(); }
    await form.getByRole("button", { name: "Copy brief", exact: true }).click();
    await page.waitForTimeout(250);
    const draft = mailtos.length > drafts ? new URL(mailtos.at(-1)).searchParams.get("body") : null;
    return { value: JSON.stringify(value), draft: !!draft, copy: (await clips()) > copies, nameLine: draft?.match(/^Name: (.*)$/m)?.[1], valid: await name.evaluate((input) => input.validity.valid), status: (await form.getByRole("status").count()) ? await form.getByRole("status").textContent() : null };
  };
  const blank = []; for (const [index, value] of BLANK_NAMES.entries()) blank.push(await run(value, index));
  const valid = []; for (const [index, value] of VALID_NAMES.entries()) valid.push(await run(value, index));
  const counts = { blankDrafts: blank.filter((r) => r.draft).length, blankCopies: blank.filter((r) => r.copy).length, validDrafts: valid.filter((r) => r.draft).length, validCopies: valid.filter((r) => r.copy).length };
  console.log(`[names ${path}]`, JSON.stringify(counts), "blank accepted:", JSON.stringify(blank.filter((r) => r.draft || r.copy).map((r) => r.value)));
  expect.soft(counts).toEqual({ blankDrafts: 0, blankCopies: 0, validDrafts: 7, validCopies: 7 });
  for (const r of blank) { expect.soft(r.valid, `blank ${r.value} must be invalid`).toBe(false); expect.soft(r.status, `blank ${r.value} must claim nothing`).toBeNull(); }
  for (const [index, r] of valid.entries()) expect.soft(r.nameLine, `valid ${r.value}`).toBe(VALID_NAMES[index].trim());
  expect(unexpectedOffsite(network), "off-site requests other than the layout's font stylesheet").toEqual([]);
  expect(network.posts).toEqual([]);
});

// A previously exposed fallback must disappear as soon as a name is erased.
// Revalidate the corrected brief by keyboard on each of the seven entry paths.
for (const path of DRAFT_PATHS) for(const width of [320,390,768,1440]) {
  test(`blank name after copy denial blocks a stale brief on ${path} at ${width}px`,async({page})=>{
    const network=await isolate(page);
    await page.setViewportSize({width,height:900});
    await page.goto(path);
    const form=page.getByRole("form",{name:"Project enquiry"});
    const name=form.getByLabel("Name",{exact:true});
    const button=form.getByRole("button",{name:"Copy brief",exact:true});
    const brief=form.getByLabel("Copy your brief",{exact:true});
    await expect(button).toBeEnabled();
    await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
      writeText:async text=>{window.__clips.push(text);throw new DOMException("Denied","NotAllowedError");}
    }}));
    await name.fill("Synthetic Reviewer");
    await form.getByLabel("Email",{exact:true}).fill("reviewer@example.com");
    await button.press("Enter");
    await expect(brief).toBeFocused();
    await name.fill("   ");
    await expect(brief).toHaveCount(0);
    await button.press("Space");
    await expect(name).toBeFocused();
    expect(await name.evaluate(el=>el.validationMessage)).toBe("Please enter your name.");
    expect(await page.evaluate(()=>window.__clips.length)).toBe(1);
    await name.fill("Corrected Reviewer");
    await button.press("Enter");
    await expect(brief).toBeFocused();
    await expect(brief).toHaveValue(/Name: Corrected Reviewer/);
    expect(await brief.evaluate(el=>el.selectionStart===0 && el.selectionEnd===el.value.length)).toBe(true);
    expect(network.posts).toEqual([]);
  });
}
