import PageShell from "@/components/sections/new/PageShell";
import PageHero from "@/components/sections/new/PageHero";
import CtaNew from "@/components/sections/new/CtaNew";
import RoiCalculator from "@/components/sections/new/RoiCalculator";
import Link from "next/link";
import { OFFER } from "@/lib/business";
import styles from "@/components/sections/new/RoiPage.module.css";

export const metadata = {
  title: "Missed-Call ROI Calculator | Webhub4U",
  description:
    "See the job revenue tied to missed calls, what each extra completed job keeps after costs, and how many cover an AI receptionist. Free, no email required.",
  alternates: { canonical: "/roi" },
};

const { setup, monthly } = OFFER.aiReceptionist;

export default function RoiPage() {
  return (
    <PageShell>
      <PageHero
        eyebrow="ROI Calculator"
        title={<>What are missed calls <span className="wh-em">actually costing you?</span></>}
        sub="Use two weeks of enquiries to estimate how many extra jobs would cover an AI receptionist."
      />
      <section className={`wh ${styles.wrap}`}>
        <div className="wh-inner">
          <RoiCalculator monthlyCost={monthly} setupCost={setup} />
          <p className={styles.note}>
            Rough math, honest assumptions — a starting point for a real
            conversation, not a quote.{" "}
            <Link href="/ai-receptionist">See how the AI receptionist works →</Link>
          </p>
        </div>
      </section>
      <CtaNew />
    </PageShell>
  );
}
