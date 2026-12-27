import { test, expect } from "@playwright/test";
const url =
  "/contact?utm_source=webhub_qa&utm_medium=internal_test&utm_campaign=whq1dec27b2ef&email=test%40example.com";
for (const width of [320, 390, 768, 1440]) {
  test(
    "Analytics opt-in, withdrawal, no personal details at " + width,
    async ({ page, context }) => {
      await page.setViewportSize({ width, height: 900 });
      const tags = [];
      await page.route("**/*", (route) => {
        const u = new URL(route.request().url());
        if (u.hostname === "127.0.0.1") return route.continue();
        if (u.hostname === "www.googletagmanager.com") {
          tags.push(u.href);
          return route.fulfill({
            contentType: "application/javascript",
            body: "document.cookie='_ga=qa; path=/'",
          });
        }
        return route.abort();
      });
      await page.goto(url);
      const settings = page.getByRole("complementary", {
        name: "Analytics preferences",
      });
      await expect(settings).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      expect(tags).toEqual([]);
      await settings.getByRole("button", { name: "Decline" }).click();
      await page.reload();
      await expect(settings).toHaveCount(0);
      await page.goto("/privacy-policy");
      const manage = page.getByRole("button", {
        name: "Change analytics settings",
      });
      await manage.click();
      expect(tags).toEqual([]);
      await settings.getByRole("button", { name: "Allow analytics" }).click();
      await expect.poll(() => tags.length).toBe(1);
      await page.goto(url);
      await expect.poll(() => tags.length).toBe(2);
      const form = page.getByRole("form", { name: "Project enquiry" });
      await form.getByLabel("Name", { exact: true }).fill("Synthetic Sample");
      await form
        .getByLabel("Email", { exact: true })
        .fill("synthetic@example.com");
      await form.getByRole("button", { name: "Open email draft" }).click();
      const events = await page.evaluate(() =>
        window.whAnalytics.map((x) => Array.from(x)),
      );
      expect(events.filter((x) => x[1] === "page_view")).toHaveLength(1);
      expect(
        events.filter((x) => x[1] === "enquiry_draft_requested"),
      ).toHaveLength(1);
      expect(JSON.stringify(events)).not.toMatch(
        /synthetic|example\.com|%40|lead_form_submit|generate_lead/i,
      );
      expect(JSON.stringify(events)).toContain("utm_source=webhub_qa");
      expect(JSON.stringify(events)).toContain("whq1dec27b2ef");
      await page.goto("/privacy-policy");
      await expect.poll(() => tags.length).toBe(3);
      await manage.click();
      await settings.getByRole("button", { name: "Decline" }).click();
      await page.waitForLoadState("load");
      await expect
        .poll(async () =>
          (await context.cookies()).some((c) => c.name === "_ga"),
        )
        .toBe(false);
      await page.goto(url);
      expect(tags).toHaveLength(3);
    },
  );
}
