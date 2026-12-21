export const VERTICALS = ["Trades / home services", "Clinic / health", "Professional services", "Restaurant / hospitality", "Retail / shop", "Other"];
export const TIMES = ["Anytime", "Morning", "Afternoon", "Evening"];
export const DEMO_SOURCES = ["webhub4u.com", "webhub4u.com/ai-receptionist", "webhub4u.com/missed-call-text-back", "ai-receptionist", "lp/ai-receptionist-google", "lp/ai-receptionist-meta", "lp-google-a", "lp-google-b", "lp-meta-a", "lp-meta-b"];
// Unknown or tampered origins fall back to the bare domain, never free text.
export const demoSource = (source) => (DEMO_SOURCES.includes(source) ? source : "webhub4u.com");
