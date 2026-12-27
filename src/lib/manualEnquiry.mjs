import { CONTACT_SERVICES } from "./contactOptions.mjs";
import { DEMO_SOURCES } from "./demoOptions.mjs";

// Options for the MANUAL enquiry flow only (mailto draft + copied brief).
// The API validators keep their own lists (CONTACT_SERVICES in
// contactRequest.mjs, DEMO_SOURCES in demoRequest.mjs) exactly as they were,
// so a manual-only choice or origin can never be admitted by the legacy
// AI-receptionist demo handler or the contact handler.
const MISSED_CALL = { value: "missed-call-text-back", label: "Missed-call text-back" };

export const MANUAL_SERVICES = CONTACT_SERVICES.flatMap((service) => (service.value === "ai-receptionist" ? [service, MISSED_CALL] : [service]));
export const manualService = (value) => MANUAL_SERVICES.find((service) => service.value === value);

export const MANUAL_ORIGINS = [...DEMO_SOURCES, "webhub4u.com/missed-call-text-back"];
// Unknown or tampered origins fall back to the bare domain, never free text.
export const manualOrigin = (source) => (MANUAL_ORIGINS.includes(source) ? source : "webhub4u.com");

// A name made only of spaces, tabs, no-break/ideographic spaces or zero-width
// characters is blank: `required` alone lets it through.
export const isBlankName = (value) => !/[^\s\u200B-\u200D\u2060\uFEFF]/.test(value ?? "");
export const BLANK_NAME_MESSAGE = "Please enter your name.";
