import { test, expect } from "@playwright/test";

// Optional live-library contract check. All collection requests are intercepted.
// Run with the site's own public stream ID on an isolated, production-mode build.
test("only one sanitized page view and one non-lead draft reach the transport", async ({
  page,
}) => {
  test.skip(!process.env.WH_CHECK_TAG);
  const hits = [],
    scripts = [];
  await page.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.hostname === "127.0.0.1") return r.continue();
    if (
      u.hostname === "www.googletagmanager.com" &&
      r.request().resourceType() === "script"
    ) {
      scripts.push(u.pathname);
      return r.continue();
    }
    if (u.pathname.endsWith("/collect")) {
      hits.push([
        u.searchParams.get("en"),
        u.searchParams.get("dl"),
        u.searchParams.get("tid"),
      ]);
      return r.fulfill({ status: 204 });
    }
    return r.abort();
  });
  await page.goto(
    "/contact?from=seo&service=seo&utm_source=webhub_qa&utm_medium=internal_test&utm_campaign=whq1dec27ac90&extra=discard",
  );
  const allow = page.getByRole("button", { name: "Allow analytics" });
  await expect(allow).toBeVisible();
  expect(scripts).toHaveLength(0);
  await allow.click();
  await expect.poll(() => hits.length, { timeout: 12000 }).toBeGreaterThan(0);
  const form = page.getByRole("form", { name: "Project enquiry" });
  await form.getByLabel("Name", { exact: true }).fill("QA sample");
  await form.getByLabel("Email", { exact: true }).fill("synthetic@example.com");
  await form.getByRole("button", { name: "Open email draft" }).click();
  await expect
    .poll(() => hits.some((x) => x[0] === "enquiry_draft_requested"), {
      timeout: 10000,
    })
    .toBe(true);
  console.log("Intercepted", scripts, hits);
  expect(hits.filter((x) => x[0] === "page_view")).toHaveLength(1);
  expect(hits.filter((x) => x[0] === "enquiry_draft_requested")).toHaveLength(
    1,
  );
  for (const [name, url, id] of hits) {
    expect(url).not.toMatch(/from=|service=|extra=|example.com/);
    expect(url).toContain("utm_campaign=whq1dec27ac90");
    expect(id).toBe(process.env.WH_CHECK_TAG);
    expect(name).not.toMatch(/lead|form_submit/);
  }
});
