// W7: manual-only enquiry options must never widen the API validators.
// Synthetic data only; providers and the webhook are local stubs, so no real
// network call, email or CRM write can happen here.
import test from "node:test";
import assert from "node:assert/strict";
import { CONTACT_SERVICES } from "../src/lib/contactOptions.mjs";
import { DEMO_SOURCES } from "../src/lib/demoOptions.mjs";
import { MANUAL_SERVICES, MANUAL_ORIGINS, manualOrigin } from "../src/lib/manualEnquiry.mjs";
import { contactEmailBody, contactEmailHref } from "../src/lib/contactEmail.mjs";
import { handleContactRequest } from "../src/lib/contactRequest.mjs";
import { handleDemoRequest } from "../src/lib/demoRequest.mjs";

// The allowlists exactly as they were on main before GH-01 (1a22920).
const ORIGINAL_SERVICES = ["web-development", "seo", "custom-software-development", "ai-receptionist", "ai-chatbot", "automation", "real-estate-websites", "not-sure"];
const ORIGINAL_SOURCES = ["webhub4u.com", "webhub4u.com/ai-receptionist", "ai-receptionist", "lp/ai-receptionist-google", "lp/ai-receptionist-meta", "lp-google-a", "lp-google-b", "lp-meta-a", "lp-meta-b"];
const MISSED_CALL_ORIGIN = "webhub4u.com/missed-call-text-back";

const request = (body) => new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const forbidden = () => assert.fail("Provider must not be called");
const demo = { name: "Synthetic Reviewer", phone: "416 555 0100", email: "reviewer@example.com", business: "Example", vertical: "Other", bestTime: "Morning", message: "Synthetic test only" };
const contact = { name: "Synthetic Reviewer", email: "reviewer@example.com", message: "Synthetic test only" };

test("W7 both API allowlists are exactly main's original lists", () => {
  assert.deepEqual(DEMO_SOURCES, ORIGINAL_SOURCES);
  assert.deepEqual(CONTACT_SERVICES.map((service) => service.value), ORIGINAL_SERVICES);
  assert.equal(DEMO_SOURCES.includes(MISSED_CALL_ORIGIN), false);
  assert.equal(CONTACT_SERVICES.some((service) => service.value === "missed-call-text-back"), false);
});

test("W7 manual lists add only the missed-call choice and origin", () => {
  assert.deepEqual(MANUAL_SERVICES.filter((service) => service.value !== "missed-call-text-back"), CONTACT_SERVICES);
  assert.deepEqual(MANUAL_SERVICES.find((service) => service.value === "missed-call-text-back"), { value: "missed-call-text-back", label: "Missed-call text-back" });
  assert.deepEqual(MANUAL_ORIGINS, [...ORIGINAL_SOURCES, MISSED_CALL_ORIGIN]);
});

test("W7 legacy AI demo handler cannot admit a missed-call origin", async () => {
  const fetcher = () => assert.fail("Webhook must not be called");
  for (const source of [MISSED_CALL_ORIGIN, manualOrigin(MISSED_CALL_ORIGIN)]) {
    const res = await handleDemoRequest(request({ ...demo, source }), { configured: true, send: forbidden, webhookUrl: "https://example.com/mock", fetcher });
    assert.equal(res.status, 400, `${source} must be rejected before any provider or ai-receptionist-demo tag`);
    assert.equal((await res.json()).outcome, "rejected");
  }
});

test("W7 legacy AI demo handler keeps its original behaviour for every original origin", async () => {
  for (const source of ORIGINAL_SOURCES) {
    assert.equal((await handleDemoRequest(request({ ...demo, source }), { configured: false, send: forbidden })).status, 503, `${source} unconfigured`);
    const calls = [];
    const fetcher = async (url, init) => { calls.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: "synthetic-id" }), { status: 200 }); };
    const res = await handleDemoRequest(request({ ...demo, source }), { configured: false, send: forbidden, webhookUrl: "https://example.com/mock", fetcher });
    assert.equal(res.status, 200, `${source} stubbed webhook`);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].source, source);
    assert.deepEqual(calls[0].tags, ["ai-receptionist-demo", "Other"]);
  }
});

test("W7 contact handler keeps its original service list", async () => {
  const res = await handleContactRequest(request({ ...contact, service: "missed-call-text-back" }), { configured: true, send: forbidden });
  assert.equal(res.status, 400);
  for (const service of ORIGINAL_SERVICES) {
    assert.equal((await handleContactRequest(request({ ...contact, service }), { configured: false, send: forbidden })).status, 503, service);
  }
});

test("W7 missed-call manual draft stays correct while the API rejects that origin", () => {
  const form = { name: "Synthetic Reviewer", email: "reviewer@example.com", service: "missed-call-text-back", business: "", phone: "", budget: "Not decided yet", timing: "Exploring options", message: "" };
  const context = { demo: true, source: manualOrigin(MISSED_CALL_ORIGIN) };
  const url = new URL(contactEmailHref(form, "owner@example.com", context));
  const body = url.searchParams.get("body");
  assert.equal(url.searchParams.get("subject"), "Missed-call text-back enquiry");
  assert.equal(body.split("\n")[0], "Hi Webhub4U, I'd like to discuss missed-call text-back.");
  assert.match(body, /\nInterested in: Missed-call text-back\n/);
  assert.match(body, /\nWebsite page: webhub4u\.com\/missed-call-text-back$/);
  assert.equal(contactEmailBody(form, context), body);
});
