import { test, expect } from "@playwright/test";
for (const [key, path] of [
  ["ROI", "/roi"],
  ["AI", "/ai-receptionist#roi"],
]) {
  for (const width of [320, 390, 768, 1440]) {
    test(`WH-${key}-${width} · Blank start, eligible enquiries, loss and reset at ${width}px`, async ({
      page,
    }) => {
      await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
      const posts = [];
      page.on("request", (r) => {
        if (r.method() === "POST") posts.push(r.url());
      });
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const root = page.locator("[data-roi=baseline]");
      const inputs = root.getByRole("spinbutton");
      await expect(inputs).toHaveCount(7);
      for (const f of await inputs.all()) {
        await expect(f).toHaveValue("");
        await expect(f).toHaveAccessibleName(/.+/);
      }
      const events = () =>
        page.evaluate(() =>
          (window.dataLayer || []).filter(
            (e) => e.event === "roi_calc_complete",
          ),
        );
      await expect(root.getByText(/Count each new caller once/)).toBeVisible();
      await expect(root.locator("[data-base=margin]")).toHaveText("—");
      await inputs.first().focus();
      for (const [i, val] of [
        "14",
        "500",
        "300",
        "50",
        "0",
        "40",
        "100",
      ].entries()) {
        if (i === 4) await inputs.nth(4).focus();
        await page.keyboard.type(val);
        if (val !== "100") await page.keyboard.press("Tab");
      }
      await expect(root.locator("[data-base=margin]")).toHaveText("C$200.00");
      await expect(root.locator("[data-base=target]")).toContainText(
        /2 jobs.*7 jobs/,
      );
      await expect(root.locator("[data-base=base] dd")).toHaveText([
        "6.08",
        "C$819.67",
        "−C$177.33",
      ]);
      await expect(root.locator("[data-base=low] dd")).toHaveText([
        "0.00",
        "−C$397.00",
        "−C$1,394.00",
      ]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await expect.poll(async () => (await events()).length).toBe(1);
      expect((await events())[0]).toMatchObject({
        calls_missed_per_week: 7,
        avg_job_value: 500,
        close_rate: 50,
        revenue_lost_monthly: 7604,
      });
      await inputs.nth(2).fill("510");
      await expect(root.locator("[data-base=margin]")).toHaveText("−C$10.00");
      await expect(root.locator("[data-base=target]")).toContainText(
        "Unreachable",
      );
      await expect(root.locator("[data-base=base] dd").nth(1)).toHaveText(
        "−C$457.83",
      );
      await inputs.nth(6).fill("5");
      await expect(root.getByRole("status")).toContainText("in order");
      await page.getByRole("button", { name: "Clear figures" }).click();
      await expect(root.locator("[data-base=margin]")).toHaveText("—");
      await expect(inputs.first()).toHaveValue("");
      expect((await events()).length).toBe(1);
      expect(posts).toEqual([]);
    });
  }
}
