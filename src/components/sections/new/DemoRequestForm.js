import ContactForm from "./ContactForm";
import { demoSource } from "@/lib/demoOptions.mjs";

// Direct email is the owner-selected lead channel until an automated provider is connected.
export default function DemoRequestForm({ source = "webhub4u.com/ai-receptionist", initialService = "ai-receptionist" }) {
  return <ContactForm initialService={initialService} demo source={demoSource(source)} />;
}
