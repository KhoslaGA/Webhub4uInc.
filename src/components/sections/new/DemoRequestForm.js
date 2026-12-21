import ContactForm from "./ContactForm";
import { manualOrigin } from "@/lib/manualEnquiry.mjs";

// Direct email is the owner-selected lead channel until an automated provider is connected.
export default function DemoRequestForm({ source = "webhub4u.com/ai-receptionist", initialService = "ai-receptionist" }) {
  return <ContactForm initialService={initialService} demo source={manualOrigin(source)} />;
}
