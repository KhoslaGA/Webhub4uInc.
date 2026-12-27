import { MANUAL_ORIGINS, manualService } from "./manualEnquiry.mjs";

// These refer to explicit internal CTA links, never an inferred referrer.
// No arbitrary query parameter or personal detail enters the source field.
const entries = new Map([
  ["seo", "webhub4u.com/services/seo"],
  ["web-development", "webhub4u.com/services/web-development"],
  [
    "custom-software-development",
    "webhub4u.com/services/custom-software-development",
  ],
  ["real-estate-websites", "webhub4u.com/real-estate-websites"],
]);
const direct = "webhub4u.com/contact";
export const entryPage = (from) => entries.get(from) || direct;
const allowed = new Set([...MANUAL_ORIGINS, ...entries.values(), direct]);
export function campaign(search) {
  if (
    search.get("utm_source") !== "webhub_qa" ||
    search.get("utm_medium") !== "internal_test"
  )
    return "";
  const tag = search.get("utm_campaign") || "";
  return /^whq1[a-z]{3}[0-9]{2}[a-f0-9]{4}$/.test(tag) ? tag : "";
}

// Only an existing, consented GA4 integration may supply the callback.
// Draft creation cannot establish receipt. Do not count it as a lead.
export function draftEvent(send, origin, service, qa) {
  if (
    typeof send !== "function" ||
    !allowed.has(origin) ||
    !manualService(service)
  )
    return;
  const params = { entry_page: origin, service, method: "mailto" };
  if (qa) params.test_traffic = "internal";
  try {
    send("event", "enquiry_draft_requested", params);
  } catch {
    /* never block mail */
  }
}
