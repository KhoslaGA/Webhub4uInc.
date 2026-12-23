import ContactForm from "./ContactForm";
import { manualOrigin } from "@/lib/manualEnquiry.mjs";

// Direct email is the owner-selected lead channel until an automated provider is connected.
// heading/submitLabel let an offer page describe itself; omitted, the AI demo wording stays.
export default function DemoRequestForm({ source = "webhub4u.com/ai-receptionist", initialService = "ai-receptionist", heading, submitLabel }) {
  return <ContactForm initialService={initialService} demo source={manualOrigin(source)} heading={heading} submitLabel={submitLabel} />;
}
