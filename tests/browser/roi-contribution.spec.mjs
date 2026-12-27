import { test, expect } from "@playwright/test";

// WH-ROI-01. Synthetic only: gtag/fbq are local recorders and every non-local
// request is aborted and counted, so nothing reaches analytics, ads or any
// provider. The layout's Google Fonts stylesheet (pre-existing; self-hosting
// is PR #10) is the one expected off-site attempt.
async function isolate(page) {
  const offsite = [];
  const posts = [];
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (route) => { offsite.push(route.request().url()); return route.abort(); });
  page.on("request", (request) => { if (request.method() === "POST") posts.push(request.url()); });
  await page.addInitScript(() => {
    window.__sinks = [];
    window.gtag = (...args) => window.__sinks.push(["gtag", ...args]);
    window.fbq = (...args) => window.__sinks.push(["fbq", ...args]);
  });
  return { offsite, posts };
}
const unexpectedOffsite = ({ offsite }) => offsite.filter((url) => !/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url));

const PAGES = [["/roi", "main"], ["/ai-receptionist#roi", "#roi"]];
const M = "\u2212";
const SLIDERS = { job: "Average job value", calls: "Calls missed per week", close: "Your close rate", kept: "Kept after variable costs" };

const hydrated = (page, scope) => page.evaluate((selector) => {
  const input = document.querySelector(`${selector} [data-roi=baseline] input`);
  return !!input && Object.keys(input).some((key) => key.startsWith("__reactProps"));
}, scope);

async function open(page, path, scope) {
  const network = await isolate(page);
  await page.goto(path);
  await expect.poll(() => hydrated(page, scope)).toBe(true);
  await page.getByRole("button", {name:"Explore a worked example"}).click();
  const root = page.locator(scope);
  return {
    network,
    root,
    slider: (key) => root.getByRole("slider", { name: SLIDERS[key], exact: true }),
    caseInput: (key) => root.getByRole("spinbutton", { name: `${key[0].toUpperCase()}${key.slice(1)} case Extra completed jobs a month`, exact: true }),
  };
}

// Sets a range input the way a drag would: native value setter, then the
// input event React listens to.
const setRange = (locator, value) => locator.evaluate((el, v) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(v));
  el.dispatchEvent(new Event("input", { bubbles: true }));
}, value);

const read = (root) => root.evaluate((el) => {
  const text = (selector, scope = el) => scope.querySelector(selector)?.textContent.replace(/\s+/g, " ").trim() ?? null;
  const card = (key) => {
    const c = el.querySelector(`[data-case=${key}]`);
    return { figures: [text("[data-roi=contribution]", c), text("[data-roi=monthly]", c), text("[data-roi=first-month]", c)], capped: !!c.querySelector("[data-roi=capped]"), invalid: !!c.querySelector("[data-roi=invalid]") };
  };
  return { opportunity: text("[data-roi=opportunity]"), stake: text("[data-roi=jobs-at-stake]"), perJob: text("[data-roi=per-job]"), breakEven: text("[data-roi=break-even]"), low: card("low"), base: card("base"), high: card("high") };
});

const roiEvents = (page) => page.evaluate(() => {
  const layer = (window.dataLayer || []).filter((entry) => entry.event === "roi_calc_complete");
  const sink = (name) => window.__sinks.filter((call) => call[0] === name && call[2] === "roi_calc_complete").length;
  return { dataLayer: layer.length, gtag: sink("gtag"), fbq: sink("fbq"), events: layer };
});

// --- calculation scenarios, end to end through the page ---------------------
const LOSS = ["C$0/mo", `${M}C$397`, `${M}C$1,394`];
const UI_SCENARIOS = [
  { name: "U01 starting assumptions: C$200 a job, break-even 2 and 7, cases −C$397 / +C$3 / +C$6", expect: {
    opportunity: "C$8,660/mo", stake: "17.3 jobs", perJob: "C$200",
    breakEven: [/^2 extra completed jobs a month cover the C\$397 monthly fee\. 7 in the first month also cover the one-time C\$997 setup\.$/],
    low: LOSS, base: ["C$400/mo", "+C$3", `${M}C$994`], high: ["C$1,400/mo", "+C$1,003", "+C$6"] } },
  { name: "U02 nothing kept after variable costs: no break-even", sliders: { kept: 0 }, expect: {
    perJob: "C$0", breakEven: [/no number of extra jobs covers the C\$397 monthly fee/], base: LOSS, high: LOSS } },
  { name: "U03 zero calls missed: nothing at stake, cases capped to zero", sliders: { calls: 0 }, expect: {
    opportunity: "C$0/mo", stake: "0 jobs", lowCapped: false, baseCapped: true, base: LOSS, high: LOSS,
    breakEven: [/Even the monthly figure is more than the 0 jobs at stake/] } },
  { name: "U04 one call a week: cases capped at 1.7 jobs", sliders: { calls: 1 }, expect: {
    stake: "1.7 jobs", baseCapped: true, base: ["C$346/mo", `${M}C$51`, `${M}C$1,048`], high: ["C$346/mo", `${M}C$51`, `${M}C$1,048`],
    breakEven: [/Even the monthly figure is more than the 1\.7 jobs at stake/] } },
  { name: "U05 C$550 job at 35%: half dollars round up", sliders: { job: 550, kept: 35 }, expect: {
    perJob: "C$193", breakEven: [/^3 extra completed jobs a month/, /8 in the first month/],
    base: ["C$385/mo", `${M}C$12`, `${M}C$1,009`], high: ["C$1,348/mo", "+C$951", `${M}C$46`] } },
  { name: "U06 C$5,000 job at 90%: one job covers month and setup", sliders: { job: 5000, kept: 90 }, expect: {
    perJob: "C$4,500", breakEven: [/^1 extra completed job a month covers the C\$397 monthly fee\. 1 in the first month also covers the one-time C\$997 setup\.$/],
    base: ["C$9,000/mo", "+C$8,603", "+C$7,606"] } },
  { name: "U07 C$100 job at 5%: break-even beyond the jobs at stake", sliders: { job: 100, kept: 5 }, expect: {
    perJob: "C$5", breakEven: [/^80 extra completed jobs a month/, /279 in the first month/, /Even the monthly figure is more than the 17\.3 jobs at stake/],
    base: ["C$10/mo", `${M}C$387`, `${M}C$1,384`] } },
  { name: "U08 typed cases 1, 6 and 2.5", cases: { low: "1", base: "6", high: "2.5" }, expect: {
    low: ["C$200/mo", `${M}C$197`, `${M}C$1,194`], base: ["C$1,200/mo", "+C$803", `${M}C$194`], high: ["C$500/mo", "+C$103", `${M}C$894`] } },
  { name: "U09 blank and negative cases count as zero; only the negative is flagged", cases: { low: "", base: "-3" }, expect: {
    lowInvalid: false, baseInvalid: true, low: LOSS, base: LOSS } },
  { name: "U10 every slider at maximum", sliders: { job: 5000, calls: 50, close: 90 }, expect: {
    opportunity: "C$974,250/mo", stake: "194.9 jobs" } },
];

for (const [path, scope] of PAGES) {
  test.describe(`ROI contribution on ${path}`, () => {
    for (const scenario of UI_SCENARIOS) {
      test(scenario.name, async ({ page }) => {
        const { network, root, slider, caseInput } = await open(page, path, scope);
        for (const [key, value] of Object.entries(scenario.sliders || {})) await setRange(slider(key), value);
        for (const [key, value] of Object.entries(scenario.cases || {})) await caseInput(key).fill(value);
        const e = scenario.expect;
        await expect.poll(async () => {
          const r = await read(root);
          const ok = (e.opportunity ?? r.opportunity) === r.opportunity && (e.stake ?? r.stake) === r.stake && (e.perJob ?? r.perJob) === r.perJob
            && (e.breakEven || []).every((pattern) => pattern.test(r.breakEven))
            && ["low", "base", "high"].every((key) => !e[key] || JSON.stringify(e[key]) === JSON.stringify(r[key].figures))
            && (e.lowCapped === undefined || e.lowCapped === r.low.capped) && (e.baseCapped === undefined || e.baseCapped === r.base.capped)
            && (e.lowInvalid === undefined || e.lowInvalid === r.low.invalid) && (e.baseInvalid === undefined || e.baseInvalid === r.base.invalid);
          return ok ? "match" : JSON.stringify(r);
        }, { message: scenario.name, timeout: 5000 }).toBe("match");
        expect(unexpectedOffsite(network)).toEqual([]);
        expect(network.posts).toEqual([]);
      });
    }

    test("keyboard alone edits every assumption; roi_calc_complete fires once with its original payload", async ({ page }) => {
      await page.clock.install();
      const { network, root, slider, caseInput } = await open(page, path, scope);
      const now = await page.evaluate(() => Date.now());
      await page.clock.pauseAt(now + 10_000);
      expect((await roiEvents(page)).dataLayer, "events while idle").toBe(0);

      // Reach the new slider from the one before it, by keyboard.
      await slider("close").focus();
      await page.keyboard.press("Tab");
      const kept = slider("kept");
      await expect(kept).toBeFocused();
      expect(await kept.evaluate((el) => getComputedStyle(el).outlineStyle), "visible focus ring").not.toBe("none");
      await page.keyboard.press("ArrowLeft");
      await expect(kept).toHaveAttribute("aria-valuetext", "35%");
      await expect(root.locator("[data-roi=per-job]")).toHaveText("C$175");
      await expect(root.locator("[data-roi=break-even]")).toContainText("3 extra completed jobs a month");
      await expect(root.locator("[data-roi=break-even]")).toContainText("8 in the first month");

      await page.keyboard.press("Tab");
      await expect(root.getByRole("link", { name: "Stop missing these calls" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(caseInput("low")).toBeFocused();
      await page.keyboard.press("ArrowUp");
      await expect(caseInput("low")).toHaveValue("1");
      await page.keyboard.press("Tab");
      await expect(caseInput("base")).toBeFocused();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("4");
      await page.keyboard.press("Tab");
      await expect(caseInput("high")).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(caseInput("high")).toHaveValue("6");
      await expect.poll(async () => { const r = await read(root); return [r.low.figures, r.base.figures, r.high.figures]; }).toEqual([
        ["C$175/mo", `${M}C$222`, `${M}C$1,219`], ["C$700/mo", "+C$303", `${M}C$694`], ["C$1,050/mo", "+C$653", `${M}C$344`],
      ]);

      await page.clock.runFor(899);
      expect((await roiEvents(page)).dataLayer, "events 899 ms after the last change").toBe(0);
      await page.clock.runFor(1);
      const first = await roiEvents(page);
      expect(first.dataLayer).toBe(1);
      const { event, ...payload } = first.events[0];
      expect(payload, "payload keys and values unchanged").toEqual({ avg_job_value: 500, calls_missed_per_week: 10, close_rate: 40, revenue_lost_monthly: 8660, first_interaction: true });

      await caseInput("high").focus();
      await page.keyboard.press("ArrowUp");
      await slider("kept").focus();
      await page.keyboard.press("ArrowRight");
      await page.clock.runFor(30_000);
      expect(await roiEvents(page), "no double count").toMatchObject({ dataLayer: 1, gtag: 1, fbq: 1 });
      console.log(`[wh-roi-01 ${path}] keyboard run events: ${JSON.stringify({ ...(await roiEvents(page)), events: undefined })}`);
      expect(unexpectedOffsite(network)).toEqual([]);
      expect(network.posts).toEqual([]);
    });

    test("no promised recovery, C$197 kept separate, CTA and metadata URLs unchanged", async ({ page }) => {
      const { root } = await open(page, path, scope);
      // The section that holds the calculator: its intro, the calculator and its note.
      const section = page.locator("section:has([data-roi=calculator])");
      await expect(section).toHaveCount(1);
      const text = (await section.innerText()).replace(/\s+/g, " ");
      expect(text).not.toMatch(/net back|likely losing|most of our clients|recover|guarantee/i);
      expect(text).toContain("not a forecast or a promise");
      expect(text).toContain("not what any service will win back");
      expect(text.match(/C\$197/g) || []).toHaveLength(1);
      await expect(section.locator("p", { hasText: "C$197" })).toContainText("is a separate service and is not part of this math");
      await expect(root.getByRole("link", { name: "Stop missing these calls" })).toHaveAttribute("href", "/contact");
      const canonical = await page.locator("link[rel=canonical]").getAttribute("href");
      expect(new URL(canonical, page.url()).pathname).toBe(path.split("#")[0]);
      expect(await page.locator("meta[name=description]").getAttribute("content")).not.toMatch(/recover/i);
    });

    for (const width of [320, 390, 768, 1440]) {
      test(`${width}px: no overflow, every control labelled and visible, cases ${width <= 390 ? "stacked" : "in one row"}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        const { network, root, slider, caseInput } = await open(page, path, scope);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "horizontal overflow").toBeLessThanOrEqual(0);
        for (const key of Object.keys(SLIDERS)) await expect(slider(key)).toBeVisible();
        for (const key of ["low", "base", "high"]) await expect(caseInput(key)).toBeVisible();
        const boxes = await root.locator("[data-case]").evaluateAll((cards) => cards.map((card) => {
          const box = card.getBoundingClientRect();
          const inside = [...card.querySelectorAll("dt, dd, input, p, label")].every((child) => { const r = child.getBoundingClientRect(); return r.left >= box.left - 0.5 && r.right <= box.right + 0.5; });
          return { left: box.left, right: box.right, top: Math.round(box.top), inside };
        }));
        expect(boxes).toHaveLength(3);
        for (const box of boxes) {
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width);
          expect(box.inside, "card content stays inside its card").toBe(true);
        }
        expect(new Set(boxes.map((box) => box.top)).size).toBe(width <= 390 ? 3 : 1);
        expect(await caseInput("base").evaluate((el) => parseFloat(getComputedStyle(el).fontSize)), "no iOS zoom on focus").toBeGreaterThanOrEqual(16);
        expect(unexpectedOffsite(network)).toEqual([]);
        expect(network.posts).toEqual([]);
      });
    }
  });
}
