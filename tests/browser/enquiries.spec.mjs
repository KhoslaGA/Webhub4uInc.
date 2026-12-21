import { test, expect } from "@playwright/test";

test("all three service CTAs preserve preselection and invalid queries are safe",async({page})=>{
  for(const service of ["web-development","seo","custom-software-development"]) {
    await page.goto(`/services/${service}`);
    await page.getByRole("link",{name:"Discuss your project"}).last().click();
    await expect(page.getByLabel("What can we help with?")).toHaveValue(service);
  }
  await page.goto("/contact?service=%3Cscript%3Ebad%3C/script%3E");
  await expect(page.getByLabel("What can we help with?")).toHaveValue("not-sure");
});

test("actual unconfigured APIs fail closed and reject unsupported methods and oversized requests",async({request})=>{
  for(const path of ["/api/sendEmail","/api/demo-request"]) {
    const response=await request.post(path,{data:{name:"Synthetic Reviewer",email:"reviewer@example.com",phone:"4165550100"}});
    expect(response.status()).toBe(503);expect((await response.json()).ok).toBe(false);
    expect((await request.get(path)).status()).toBe(405);
    expect((await request.post(path,{data:{extra:"x".repeat(17000)}})).status()).toBe(413);
  }
});

test("keyboard menu and service FAQ are operable",async({page})=>{
  await page.setViewportSize({width:390,height:844});await page.goto("/services/seo");
  const menu=page.getByRole("button",{name:"Toggle menu"});await menu.focus();await page.keyboard.press("Enter");
  await expect(menu).toHaveAttribute("aria-expanded","true");await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded","false");
  const question=page.getByText("Can you guarantee a first-page ranking?",{exact:true});await question.focus();await page.keyboard.press("Enter");
  await expect(page.getByText(/^No\. Search results depend/)).toBeVisible();
});

for(const width of [320,390,768,1440]) test(`key pages have no horizontal overflow at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  for(const path of ["/","/services","/services/web-development","/services/seo","/services/custom-software-development","/projects","/projects/rate-family","/projects/insurimple","/contact","/ai-receptionist","/missed-call-text-back"]) {
    await page.goto(path);
    await expect(page.locator("h1")).toHaveCount(1);
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
    expect(overflow,`${path} overflow at ${width}`).toBe(false);
    const broken=await page.locator("img").evaluateAll(images=>images.filter(img=>img.complete&&img.naturalWidth===0).map(img=>img.src));
    expect(broken).toEqual([]);
  }
});


test("direct-email enquiry keeps details, optional fields and service context", async ({ page }) => {
  let submissions = 0;
  await page.route("**/api/sendEmail", async route => { submissions++; await route.abort(); });
  await page.goto("/contact?service=seo#project-enquiry");
  await expect(page.getByLabel("What can we help with?")).toHaveValue("seo");
  await expect(page.getByLabel("Business (optional)", { exact: true })).not.toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Synthetic Reviewer");
  await page.getByLabel("Email", { exact: true }).fill("reviewer@example.com");
  await page.getByLabel("What would you like to build or improve? (optional)").fill("A clearer local service website.");
  await page.getByText("Add business, phone, budget or timing", { exact: false }).click();
  await page.getByLabel("Business (optional)", { exact: true }).fill("Example Studio");
  await page.getByRole("button", { name: "Open email draft" }).click();
  await expect(page.getByRole("status")).toContainText("press Send there");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Synthetic Reviewer");
  expect(submissions).toBe(0);
});

test("copy-brief fallback preserves the enquiry when clipboard is unavailable", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("Unavailable"); } } }));
  await page.goto("/contact?service=web-development");
  await page.getByLabel("Name", { exact: true }).fill("Synthetic Reviewer");
  await page.getByLabel("Email", { exact: true }).fill("reviewer@example.com");
  await page.getByRole("button", { name: "Copy brief", exact: true }).click();
  await expect(page.getByLabel("Copy your brief", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Copy your brief", { exact: true })).toHaveValue(/Interested in: Web development/);
  await expect(page.getByRole("status")).toContainText("Select and copy");
});

test("project CTA opens the brief and remains visible without motion", async ({ page }) => {
  await page.goto("/projects");
  const cta = page.getByRole("region", { name: "Have a project in mind? Let's make a plan." });
  const link = cta.getByRole("link", { name: "Start your project" });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/contact#project-enquiry$/);
  await expect(page.getByRole("form", { name: "Project enquiry" })).toBeVisible();
});


for (const path of ["/ai-receptionist#demo", "/lp/ai-receptionist-google#lp-demo", "/lp/ai-receptionist-meta#lp-demo"]) test(`demo enquiry uses direct email on ${path}`, async ({ page }) => {
  let submissions = 0;
  await page.route("**/api/demo-request", async route => { submissions++; await route.abort(); });
  await page.goto(path);
  await expect(page.getByLabel("What can we help with?")).toHaveValue("ai-receptionist");
  await page.getByLabel("Name", { exact: true }).fill("Synthetic Reviewer");
  await page.getByLabel("Email", { exact: true }).fill("reviewer@example.com");
  await page.getByRole("button", { name: "Open demo email" }).click();
  await expect(page.getByRole("status")).toContainText("press Send there");
  expect(submissions).toBe(0);
});


// --- Offer-page enquiry drafts (GH-01). Synthetic details only; the mailto is
// captured from the navigation request and never opened, nothing is sent.
async function captureMailto(page) {
  const urls = [];
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.enable");
  cdp.on("Page.frameRequestedNavigation", (event) => { if (event.url.startsWith("mailto:")) urls.push(event.url); });
  return urls;
}
const decode = (mailto) => {
  const url = new URL(mailto);
  const body = url.searchParams.get("body");
  return { subject: url.searchParams.get("subject"), body, opener: body.split("\n")[0], interest: body.match(/Interested in: (.*)/)?.[1], source: body.match(/Website page: (.*)/)?.[1] };
};
const MCTB_DRAFT = { subject: "Missed-call text-back enquiry", opener: "Hi Webhub4U, I'd like to discuss missed-call text-back.", interest: "Missed-call text-back", source: "webhub4u.com/missed-call-text-back" };
const fillSynthetic = async (form) => {
  await form.getByLabel("Name", { exact: true }).fill("Synthetic Reviewer");
  await form.getByLabel("Email", { exact: true }).fill("reviewer@example.com");
};

test.describe("missed-call text-back enquiry", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  for (const width of [390, 768, 1440]) test(`W1 defaults to missed-call text-back with its own subject, opener and origin at ${width}px`, async ({ page }) => {
    let apiCalls = 0;
    await page.route("**/api/**", async (route) => { apiCalls++; await route.abort(); });
    await page.setViewportSize({ width, height: 900 });
    const mailtos = await captureMailto(page);
    await page.goto("/missed-call-text-back#start");
    const form = page.getByRole("form", { name: "Project enquiry" });
    await expect(form.getByLabel("What can we help with?")).toHaveValue("missed-call-text-back");
    await fillSynthetic(form);
    await form.getByRole("button", { name: "Copy brief", exact: true }).click();
    await expect(form.getByRole("status")).toContainText("Brief copied");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    await form.getByRole("button", { name: "Open demo email" }).click();
    await expect(form.getByRole("status")).toContainText("press Send there");
    await expect.poll(() => mailtos.length).toBe(1);
    const draft = decode(mailtos[0]);
    expect({ subject: draft.subject, opener: draft.opener, interest: draft.interest, source: draft.source }).toEqual(MCTB_DRAFT);
    expect(copied).toBe(draft.body);
    expect(draft.body).not.toContain("AI receptionist");
    await expect(form.getByLabel("Name", { exact: true })).toHaveValue("Synthetic Reviewer");
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
    expect(apiCalls).toBe(0);
  });

  test("W2 changing service updates subject, opener and interest together and keeps the origin", async ({ page }) => {
    const mailtos = await captureMailto(page);
    const cases = [
      ["/missed-call-text-back#start", "web-development", { subject: "Project enquiry — Web development", opener: "Hi Webhub4U, I'd like to discuss a project.", interest: "Web development", source: "webhub4u.com/missed-call-text-back" }],
      ["/missed-call-text-back#start", "ai-receptionist", { subject: "AI receptionist demo enquiry", opener: "Hi Webhub4U, I'd like to discuss an AI receptionist demo.", interest: "AI receptionist", source: "webhub4u.com/missed-call-text-back" }],
      ["/ai-receptionist#demo", "missed-call-text-back", { ...MCTB_DRAFT, source: "webhub4u.com/ai-receptionist" }],
    ];
    for (const [path, service, expected] of cases) {
      await page.goto(path);
      const form = page.getByRole("form", { name: "Project enquiry" });
      await fillSynthetic(form);
      await form.getByLabel("What can we help with?").selectOption(service);
      await form.getByRole("button", { name: "Copy brief", exact: true }).click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      const before = mailtos.length;
      await form.getByRole("button", { name: "Open demo email" }).click();
      await expect.poll(() => mailtos.length).toBe(before + 1);
      const draft = decode(mailtos.at(-1));
      expect({ subject: draft.subject, opener: draft.opener, interest: draft.interest, source: draft.source }, `${path} → ${service}`).toEqual(expected);
      expect(copied).toBe(draft.body);
    }
  });

  test("W3 AI receptionist page and campaign routes keep their exact demo draft", async ({ page }) => {
    const mailtos = await captureMailto(page);
    for (const [path, source] of [["/ai-receptionist#demo", "webhub4u.com/ai-receptionist"], ["/lp/ai-receptionist-google#lp-demo", "lp-google-a"], ["/lp/ai-receptionist-google?v=b#lp-demo", "lp-google-b"], ["/lp/ai-receptionist-meta#lp-demo", "lp-meta-a"]]) {
      await page.goto(path);
      const form = page.getByRole("form", { name: "Project enquiry" });
      await expect(form.getByLabel("What can we help with?")).toHaveValue("ai-receptionist");
      await fillSynthetic(form);
      const before = mailtos.length;
      await form.getByRole("button", { name: "Open demo email" }).click();
      await expect.poll(() => mailtos.length).toBe(before + 1);
      const draft = decode(mailtos.at(-1));
      expect({ subject: draft.subject, opener: draft.opener, interest: draft.interest, source: draft.source }, path).toEqual({ subject: "AI receptionist demo enquiry", opener: "Hi Webhub4U, I'd like to discuss an AI receptionist demo.", interest: "AI receptionist", source });
    }
  });

  test("W4 standard contact draft is unchanged and adds no page line", async ({ page }) => {
    const mailtos = await captureMailto(page);
    for (const [query, label] of [["", "Not sure yet"], ["?service=seo", "SEO & local search"], ["?service=ai-receptionist", "AI receptionist"]]) {
      await page.goto(`/contact${query}#project-enquiry`);
      const form = page.getByRole("form", { name: "Project enquiry" });
      await fillSynthetic(form);
      const before = mailtos.length;
      await form.getByRole("button", { name: "Open email draft" }).click();
      await expect.poll(() => mailtos.length).toBe(before + 1);
      const draft = decode(mailtos.at(-1));
      expect({ subject: draft.subject, opener: draft.opener, interest: draft.interest, source: draft.source }).toEqual({ subject: `Project enquiry — ${label}`, opener: "Hi Webhub4U, I'd like to discuss a project.", interest: label, source: undefined });
    }
  });

  test("W6 keyboard-only completion, required-field validation, copy fallback and phone stay intact", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const mailtos = await captureMailto(page);
    await page.goto("/missed-call-text-back#start");
    const form = page.getByRole("form", { name: "Project enquiry" });
    // Validation: an empty submit opens no draft and claims nothing.
    await form.getByRole("button", { name: "Open demo email" }).click();
    expect(await form.getByLabel("Name", { exact: true }).evaluate((input) => input.validity.valueMissing)).toBe(true);
    await expect(form.getByRole("status")).toHaveCount(0);
    expect(mailtos).toHaveLength(0);
    // Keyboard only: type, tab, submit with Enter.
    await form.getByLabel("Name", { exact: true }).focus();
    await page.keyboard.type("Synthetic Reviewer");
    await page.keyboard.press("Tab");
    await expect(form.getByLabel("Email", { exact: true })).toBeFocused();
    await page.keyboard.type("reviewer@example.com");
    await page.keyboard.press("Enter");
    await expect.poll(() => mailtos.length).toBe(1);
    expect(decode(mailtos[0]).source).toBe("webhub4u.com/missed-call-text-back");
    await expect(form.getByRole("status")).toContainText("press Send there");
    // Phone fallback is present beside the form (not clicked: that fires analytics).
    await expect(page.getByText("Prefer to call?").getByRole("link")).toHaveAttribute("href", /^tel:/);
  });
});

test("W6 copy fallback on the missed-call page keeps the missed-call brief when clipboard is unavailable", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("Unavailable"); } } }));
  await page.goto("/missed-call-text-back#start");
  const form = page.getByRole("form", { name: "Project enquiry" });
  await fillSynthetic(form);
  await form.getByRole("button", { name: "Copy brief", exact: true }).click();
  const brief = form.getByLabel("Copy your brief", { exact: true });
  await expect(brief).toBeFocused();
  await expect(brief).toHaveValue(/^Hi Webhub4U, I'd like to discuss missed-call text-back\./);
  await expect(brief).toHaveValue(/Interested in: Missed-call text-back/);
  await expect(brief).toHaveValue(/Website page: webhub4u\.com\/missed-call-text-back$/);
  await expect(form.getByRole("status")).toContainText("Select and copy");
});
