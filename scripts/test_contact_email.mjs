import test from "node:test";
import assert from "node:assert/strict";
import { contactEmailBody, contactEmailHref } from "../src/lib/contactEmail.mjs";
import { CONTACT_SERVICES } from "../src/lib/contactOptions.mjs";
import { DEMO_SOURCES, demoSource } from "../src/lib/demoOptions.mjs";

const form = { name: "A & B", email: "reviewer+test@example.com", service: "seo", message: "A website? Yes & more.\nSecond line: café", business: "Example Studio", phone: "416 555 0100", budget: "Not decided yet", timing: "Exploring options" };

test("email draft preserves the brief and cannot turn user content into mail headers", () => {
  const url = new URL(contactEmailHref(form, "owner@example.com"));
  assert.equal(url.protocol, "mailto:");
  assert.equal(url.pathname, "owner@example.com");
  assert.deepEqual([...url.searchParams.keys()], ["subject", "body"]);
  assert.equal(url.searchParams.get("subject"), "Project enquiry — SEO & local search");
  assert.equal(url.searchParams.get("body"), contactEmailBody(form));
  assert.ok(url.searchParams.get("body").includes(form.message));
  const injected = new URL(contactEmailHref({ ...form, message: "&bcc=other@example.com#fragment" }, "owner@example.com"));
  assert.equal(injected.searchParams.has("bcc"), false);
  assert.equal(injected.hash, "");
});

test("minimal email brief omits empty optional fields and handles unknown services", () => {
  const brief = contactEmailBody({ ...form, business: " ", phone: "", message: "", service: "unknown" });
  assert.match(brief, /Interested in: Not sure yet/);
  assert.doesNotMatch(brief, /Business:|Phone:|Project outline:/);
  assert.match(brief, /Email: reviewer\+test@example.com/);
});


test("demo draft retains its purpose and originating page", () => {
  const draft = new URL(contactEmailHref({ ...form, service: "ai-receptionist" }, "owner@example.com", { demo: true, source: "lp/ai-receptionist-google" }));
  assert.equal(draft.searchParams.get("subject"), "AI receptionist demo enquiry");
  assert.match(draft.searchParams.get("body"), /AI receptionist demo/);
  assert.match(draft.searchParams.get("body"), /Website page: lp\/ai-receptionist-google/);
});

// Decoded draft as the visitor's email app receives it, plus the copied brief.
const draftFor = (service, context) => {
  const url = new URL(contactEmailHref({ ...form, service }, "owner@example.com", context));
  const body = url.searchParams.get("body");
  return { subject: url.searchParams.get("subject"), opener: body.split("\n")[0], interest: body.match(/Interested in: (.*)/)[1], source: (body.match(/Website page: (.*)/) || [])[1], body, copied: contactEmailBody({ ...form, service }, context) };
};
const MCTB = { demo: true, source: demoSource("webhub4u.com/missed-call-text-back") };

test("W1 missed-call page draft names missed-call text-back and its exact origin", () => {
  const d = draftFor("missed-call-text-back", MCTB);
  assert.equal(d.subject, "Missed-call text-back enquiry");
  assert.equal(d.opener, "Hi Webhub4U, I'd like to discuss missed-call text-back.");
  assert.equal(d.interest, "Missed-call text-back");
  assert.equal(d.source, "webhub4u.com/missed-call-text-back");
  assert.equal(d.copied, d.body, "copied brief must match the mailto body");
  assert.doesNotMatch(d.body, /AI receptionist/);
});

test("W2 changing service keeps subject, opener and interest consistent and retains the origin", () => {
  for (const origin of ["webhub4u.com/missed-call-text-back", "webhub4u.com/ai-receptionist", "lp-google-a"]) {
    for (const { value, label } of CONTACT_SERVICES) {
      const d = draftFor(value, { demo: true, source: demoSource(origin) });
      assert.equal(d.interest, label, `${origin} → ${value}`);
      assert.equal(d.source, origin, `${origin} → ${value} must keep its origin`);
      assert.equal(d.copied, d.body);
      if (value === "ai-receptionist") assert.equal(d.subject, "AI receptionist demo enquiry");
      else if (value === "missed-call-text-back") assert.equal(d.subject, "Missed-call text-back enquiry");
      else {
        assert.equal(d.subject, `Project enquiry — ${label}`, `${origin} → ${value}`);
        assert.equal(d.opener, "Hi Webhub4U, I'd like to discuss a project.");
      }
      if (value !== "ai-receptionist") assert.doesNotMatch(d.opener, /AI receptionist/, `${origin} → ${value}`);
    }
  }
});

test("W3 AI receptionist page and campaign routes keep their exact demo draft", () => {
  for (const origin of ["webhub4u.com/ai-receptionist", "lp-google-a", "lp-google-b", "lp-meta-a", "lp-meta-b"]) {
    const d = draftFor("ai-receptionist", { demo: true, source: demoSource(origin) });
    assert.equal(d.subject, "AI receptionist demo enquiry");
    assert.equal(d.opener, "Hi Webhub4U, I'd like to discuss an AI receptionist demo.");
    assert.equal(d.interest, "AI receptionist");
    assert.equal(d.source, origin);
  }
});

test("W4 standard contact form wording is unchanged for every service, including the offer services", () => {
  for (const { value, label } of CONTACT_SERVICES) {
    const d = draftFor(value, {});
    assert.equal(d.subject, `Project enquiry — ${label}`);
    assert.equal(d.opener, "Hi Webhub4U, I'd like to discuss a project.");
    assert.equal(d.source, undefined, "contact form adds no page line");
  }
});

test("W5 unknown or tampered origins fall back to the bare domain", () => {
  assert.ok(DEMO_SOURCES.includes("webhub4u.com/missed-call-text-back"));
  for (const bad of [undefined, "", "evil.example", "webhub4u.com/missed-call-text-back\nBcc: x@example.com", "lp-google-c"]) assert.equal(demoSource(bad), "webhub4u.com");
  assert.equal(draftFor("missed-call-text-back", { demo: true, source: demoSource("evil.example") }).source, "webhub4u.com");
});
