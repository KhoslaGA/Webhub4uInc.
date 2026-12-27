import { test, expect } from "@playwright/test";

const mark = "whq1dec27b2ef";
const entry =
  "/contact?utm_source=webhub_qa&utm_medium=internal_test&utm_campaign=" + mark;

async function setup(page, consent) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript((value) => {
    window.eventsQA = [];
    window.webhubAnalyticsConsent = value;
    window.gtag = (...args) => window.eventsQA.push(args);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.copyQA = text;
        },
      },
    });
  }, consent);
}
for (const consent of [false, true])
  test(
    "Draft intent only with opt-in, consent " + consent,
    async ({ page }) => {
      await setup(page, consent);
      await page.goto(entry);
      const form = page.getByRole("form", { name: "Project enquiry" });
      const submit = form.getByRole("button", { name: "Open email draft" });
      await expect(submit).toBeEnabled();
      await form
        .getByLabel("Email", { exact: true })
        .fill("synthetic@example.com");
      await form.getByLabel("Name", { exact: true }).fill("  ");
      await submit.click();
      await form.getByLabel("Name", { exact: true }).fill("QA Synthetic");
      await form
        .getByRole("combobox")
        .first()
        .selectOption("missed-call-text-back");
      await form.getByRole("button", { name: "Copy brief" }).click();
      expect(await page.evaluate(() => window.copyQA)).toContain(
        "Website page: webhub4u.com/contact\n\nInternal QA campaign: " + mark,
      );
      expect(await page.evaluate(() => window.eventsQA)).toEqual([]);
      await submit.click();
      await expect(form.getByRole("status")).toContainText("press Send");
      expect(await page.evaluate(() => window.eventsQA)).toEqual(
        consent
          ? [
              [
                "event",
                "enquiry_draft_requested",
                {
                  entry_page: "webhub4u.com/contact",
                  service: "missed-call-text-back",
                  method: "mailto",
                  test_traffic: "internal",
                },
              ],
            ]
          : [],
      );
    },
  );
for (const slug of [
  "seo",
  "custom-software-development",
  "web-development",
  "real-estate-websites",
  "tampered%0Abcc%3Afake",
])
  test("Source survives an edited service " + slug, async ({ page }) => {
    await setup(page, false);
    await page.goto(
      "/contact?from=" +
        slug +
        "&service=seo&utm_campaign=secret%40example.com",
    );
    const form = page.getByRole("form", { name: "Project enquiry" });
    const button = form.getByRole("button", { name: "Copy brief" });
    await expect(button).toBeEnabled();
    await form.getByLabel("Name", { exact: true }).fill("QA");
    await form
      .getByRole("combobox")
      .first()
      .selectOption("missed-call-text-back");
    await button.click();
    const val = await page.evaluate(() => window.copyQA);
    const expected = slug.startsWith("tampered")
      ? "contact"
      : slug === "real-estate-websites"
        ? slug
        : "services/" + slug;
    expect(val).toContain("Website page: webhub4u.com/" + expected);
    expect(val).toContain("Interested in: Missed-call text-back");
    expect(val).not.toMatch(/secret|bcc|tampered/i);
  });
