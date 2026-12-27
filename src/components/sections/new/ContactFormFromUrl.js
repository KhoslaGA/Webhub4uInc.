"use client";
import { useSearchParams } from "next/navigation";
import { entryPage, campaign } from "@/lib/enquiryAttribution.mjs";
import ContactForm from "./ContactForm";

export default function ContactFormFromUrl() {
  const searchParams = useSearchParams();
  const service = searchParams.get("service") || "not-sure";
  const source = entryPage(searchParams.get("from"));
  const testCampaign = campaign(searchParams);
  return <ContactForm key={[source, service, testCampaign].join(":")} initialService={service} source={source} testCampaign={testCampaign} />;
}
