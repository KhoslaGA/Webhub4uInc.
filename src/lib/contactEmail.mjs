import { contactService } from "./contactOptions.mjs";

// Offer-page (demo) wording, keyed by the SELECTED service so the subject,
// opener and "Interested in" line always describe the same thing. Any other
// service, and the plain contact form, keep the general project wording.
const DEMO_COPY = {
  "ai-receptionist": { subject: "AI receptionist demo enquiry", opener: "Hi Webhub4U, I'd like to discuss an AI receptionist demo." },
  "missed-call-text-back": { subject: "Missed-call text-back enquiry", opener: "Hi Webhub4U, I'd like to discuss missed-call text-back." },
};

export function contactEmailCopy(form, { demo = false } = {}) {
  const service = contactService(form.service);
  return (demo && DEMO_COPY[service?.value]) || { subject: `Project enquiry — ${service?.label || "Let's talk"}`, opener: "Hi Webhub4U, I'd like to discuss a project." };
}

export function contactEmailBody(form, { demo = false, source = "" } = {}) {
  return [
    contactEmailCopy(form, { demo }).opener,
    `Name: ${form.name.trim()}`,
    `Email: ${form.email.trim()}`,
    `Interested in: ${contactService(form.service)?.label || "Not sure yet"}`,
    form.business.trim() && `Business: ${form.business.trim()}`,
    form.phone.trim() && `Phone: ${form.phone.trim()}`,
    `Budget: ${form.budget}`,
    `Timing: ${form.timing}`,
    form.message.trim() && `Project outline:\n${form.message.trim()}`,
    source && `Website page: ${source}`,
  ].filter(Boolean).join("\n\n");
}

export function contactEmailHref(form, recipient, context = {}) {
  const { subject } = contactEmailCopy(form, context);
  return `mailto:${recipient}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(contactEmailBody(form, context))}`;
}
