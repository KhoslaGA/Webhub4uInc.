"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { track } from "@/lib/analytics";
import { OFFER } from "@/lib/business";
import { roiModel, SCENARIOS, cad, signedCad, jobs } from "@/lib/roiMath.mjs";
import styles from "./RoiCalculator.module.css";

import { baseline, fields } from "@/lib/recoveryBaseline.mjs";

const money = new Intl.NumberFormat("en-CA", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
function amount(value) {
  return (value <= -0.005 ? "−" : "") + "C$" + money.format(Math.abs(value));
}

function RoiCalculator(props) {
  const {
    monthlyCost = OFFER.aiReceptionist.monthly,
    setupCost = OFFER.aiReceptionist.setup,
  } = props;
  const [example, showExample] = useState(false);
  const [input, set] = useState({});
  const fired = useRef(false);
  const result = useMemo(
    () => baseline(input, monthlyCost, setupCost),
    [input, monthlyCost, setupCost],
  );
  useEffect(() => {
    if (example || !result.values || fired.current) return;
    const timer = setTimeout(() => {
      fired.current = true;
      const { count, value, close } = result.values;
      track("roi_calc_complete", {
        avg_job_value: value,
        calls_missed_per_week: count / 2,
        close_rate: close,
        revenue_lost_monthly: Math.round(result.opportunity),
        first_interaction: true,
      });
    }, 900);
    return () => clearTimeout(timer);
  }, [example, result]);
  const target = (n) =>
    n === null ? "Unreachable" : n + (n === 1 ? " job" : " jobs");
  return (
    <div className={styles.baseline}>
      <div className={styles.mode}>
        <strong>
          {example
            ? "Fictional example · edit the assumptions"
            : "Your last 14 days"}
        </strong>
        <button
          type="button"
          aria-pressed={example}
          onClick={() => showExample(!example)}
        >
          {example ? "Back to my figures" : "Explore a worked example"}
        </button>
        {!example && (
          <button type="button" onClick={() => set({})}>
            Clear figures
          </button>
        )}
      </div>
      {example ? (
        <ExampleCalculator {...props} fired={fired} />
      ) : (
        <div className={styles.calc} data-roi="baseline">
          <div className={styles.controls}>
            <p className={styles.casesIntro}>
              Count each new caller once by phone number. Exclude spam, existing
              customers, repeat calls, voicemails and anyone already reached or
              booked. Enter totals only. Credit each enquiry to one service.
            </p>
            {Object.entries(fields)
              .slice(0, 4)
              .map(([key, label]) => (
                <label key={key} className={styles.control}>
                  {label}
                  <input
                    className={styles.caseInput}
                    type="number"
                    min="0"
                    max={key === "close" ? 100 : key === "count" ? 1e6 : 1e8}
                    step={key === "count" ? 1 : 0.01}
                    value={input[key] ?? ""}
                    onChange={(e) => set({ ...input, [key]: e.target.value })}
                  />
                </label>
              ))}
            <p className={styles.fine}>
              Use pre-tax sales. Include the extra labour, materials and travel
              each job requires.
            </p>
          </div>
          <div className={styles.result} aria-live="polite">
            <p className={styles.resultLabel}>Contribution per job</p>
            <p className={styles.netGain} data-base="margin">
              {result.values ? amount(result.margin) : "—"}
            </p>
            <p className={styles.detail}>
              Illustrative AI receptionist fees of {cad(monthlyCost)} a month
              plus {cad(setupCost)} setup. This is an estimate, not a quote.
              Text-back is separate and excluded.
            </p>
            <div className={styles.divider} />
            {result.values ? (
              <>
                <p className={styles.netLabel}>Extra jobs to break even</p>
                <p className={styles.detail} data-base="target">
                  Monthly · {target(result.monthlyJobs)}
                  <br />
                  First month · {target(result.firstJobs)}
                </p>
                <p className={styles.detail}>
                  {result.margin <= 0
                    ? "Each job adds zero or less after costs."
                    : result.firstJobs > result.possible
                      ? "The first month needs more jobs than this baseline supports on average."
                      : ""}
                </p>
                <p className={styles.detail}>
                  At full recovery, about {jobs(result.possible)} jobs per month
                  represent {amount(result.opportunity)} in sales before costs.
                </p>
              </>
            ) : (
              <p className={styles.detail}>
                {result.error ||
                  "Complete all seven fields to see your estimate. Enter zero where applicable."}
              </p>
            )}
            <Link
              href="/contact"
              className={`wh-btn wh-btn--primary ${styles.cta}`}
            >
              Discuss your figures
            </Link>
          </div>
          <div className={styles.cases}>
            <p className={styles.casesTitle}>
              How many callers might you reach again?
            </p>
            <p className={styles.casesIntro}>
              Estimate three percentages from 0 to 100. Your close rate applies
              once, after you reach the caller.
            </p>
            <div className={styles.caseGrid}>
              {SCENARIOS.map((key, i) => {
                const row = result.cases?.[i];
                return (
                  <div key={key} className={styles.case} data-base={key}>
                    <label className={styles.control}>
                      {fields[key]}
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        className={styles.caseInput}
                        value={input[key] ?? ""}
                        onChange={(e) =>
                          set({ ...input, [key]: e.target.value })
                        }
                      />
                    </label>
                    <dl className={styles.figures}>
                      <div>
                        <dt>Extra jobs per month</dt>
                        <dd>{row ? row.jobs.toFixed(2) : "—"}</dd>
                      </div>
                      <div>
                        <dt>Monthly after fees</dt>
                        <dd>{row ? amount(row.net) : "—"}</dd>
                      </div>
                      <div>
                        <dt>First month after setup</dt>
                        <dd>{row ? amount(row.first) : "—"}</dd>
                      </div>
                    </dl>
                  </div>
                );
              })}
            </div>
            <p role="status" className={styles.caseNote}>
              {result.error}
            </p>
            <p className={styles.fine}>
              We convert 14 days to an average month using 365 ÷ 168. We
              multiply enquiries by recovery and close rates, then subtract
              variable costs and fees. Fractional jobs are averages. Break-even
              rounds up to whole jobs. Taxes and fixed overhead are excluded.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

const CASE_LABELS = { low: "Low case", base: "Base case", high: "High case" };
// Starting assumptions for the visitor to replace: none, two and seven extra
// completed jobs a month. They illustrate a loss, a near break-even month
// and a first-month break-even at the starting inputs; they are not results.
const START_JOBS = { low: "0", base: "2", high: "7" };

// Colour follows the displayed sign, which is always shown as text too.
const tone = (n) =>
  signedCad(n).startsWith("+")
    ? styles.pos
    : signedCad(n).startsWith("\u2212")
      ? styles.neg
      : styles.zero;
const plural = (n, one, many) => (n === 1 ? one : many);

/**
 * Missed-call ROI calculator for the AI Receptionist offer. It keeps three
 * things apart: the opportunity (job revenue tied to missed calls, before
 * costs), what an extra completed job keeps after variable costs, and the
 * visitor's own low/base/high cases against the displayed fees: monthlyCost
 * every month, plus setupCost once in the first month. It promises no
 * recovery. Fires `roi_calc_complete` once per view, 900 ms after the
 * visitor's first deliberate change settles, so it lands as a single GA4
 * conversion event.
 */
const ExampleCalculator = ({
  fired,
  monthlyCost = OFFER.aiReceptionist.monthly,
  setupCost = OFFER.aiReceptionist.setup,
  compact = false,
}) => {
  const id = useId();
  const [jobValue, setJobValue] = useState(500);
  const [callsMissed, setCallsMissed] = useState(10);
  const [closeRate, setCloseRate] = useState(40);
  const [kept, setKept] = useState(40);
  const [extraJobs, setExtraJobs] = useState(START_JOBS);
  // Only a visitor's own input counts: mounting or idling never does.
  const [touched, setTouched] = useState(false);
  const byVisitor = (set) => (value) => {
    setTouched(true);
    set(value);
  };
  const setCase = (key) =>
    byVisitor((value) =>
      setExtraJobs((current) => ({ ...current, [key]: value })),
    );

  const m = useMemo(
    () =>
      roiModel({
        jobValue,
        callsMissedPerWeek: callsMissed,
        closeRatePct: closeRate,
        contributionPct: kept,
        monthlyFee: monthlyCost,
        setupFee: setupCost,
        extraJobs,
      }),
    [jobValue, callsMissed, closeRate, kept, monthlyCost, setupCost, extraJobs],
  );

  // Fire the conversion event once, after the first deliberate change settles
  // (debounced); later changes never fire again, so one view counts once.
  // Payload keys are unchanged: revenue_lost_monthly is the opportunity.

  useEffect(() => {
    if (!touched || fired.current) return;
    const t = setTimeout(() => {
      fired.current = true;
      track("roi_calc_complete", {
        avg_job_value: jobValue,
        calls_missed_per_week: callsMissed,
        close_rate: closeRate,
        revenue_lost_monthly: Math.round(m.revenueAtStake),
        first_interaction: true,
      });
    }, 900);
    return () => clearTimeout(t);
  }, [
    fired,
    touched,
    jobValue,
    callsMissed,
    closeRate,
    kept,
    extraJobs,
    m.revenueAtStake,
  ]);

  const fee = cad(m.monthlyFee);
  const setup = cad(m.setupFee);

  return (
    <div
      className={`${styles.calc} ${compact ? styles.compact : ""}`}
      data-roi="calculator"
    >
      <div className={styles.controls} role="group" aria-label="Your numbers">
        <Control
          label="Average job value"
          valueText={cad(jobValue)}
          min={100}
          max={5000}
          step={50}
          raw={jobValue}
          onChange={byVisitor(setJobValue)}
        />
        <Control
          label="Calls missed per week"
          valueText={String(callsMissed)}
          min={0}
          max={50}
          step={1}
          raw={callsMissed}
          onChange={byVisitor(setCallsMissed)}
        />
        <Control
          label="Your close rate"
          hint="Share of callers you reach who book a job."
          valueText={closeRate + "%"}
          min={0}
          max={90}
          step={5}
          raw={closeRate}
          onChange={byVisitor(setCloseRate)}
        />
        <Control
          label="Kept after variable costs"
          hint="Share of each job left after materials, labour and other costs that rise with the job."
          valueText={kept + "%"}
          min={0}
          max={100}
          step={5}
          raw={kept}
          onChange={byVisitor(setKept)}
        />
      </div>

      <div className={styles.result}>
        <p className={styles.resultLabel}>Missed-call opportunity</p>
        <p className={styles.big} data-roi="opportunity">
          {cad(m.revenueAtStake)}
          <span>/mo</span>
        </p>
        <p className={styles.detail}>
          ~{Math.round(m.missedCallsPerMonth)} missed calls a month ×{" "}
          {closeRate}% close ={" "}
          <strong data-roi="jobs-at-stake">{jobs(m.jobsAtStake)} jobs</strong>{" "}
          at stake. That&apos;s job revenue before costs: not profit, and not
          what any service will win back.
        </p>
        <div className={styles.divider} />
        <p className={styles.netLabel}>Each extra completed job keeps</p>
        <p className={styles.netGain} data-roi="per-job">
          {cad(m.contributionPerJob)}
        </p>
        <p className={styles.detail}>
          {cad(jobValue)} job × {kept}% kept after variable costs.
        </p>
        <div className={styles.divider} />
        <p className={styles.netLabel}>Break-even</p>
        <p
          className={styles.detail}
          data-roi="break-even"
          aria-live="polite"
          aria-atomic="true"
        >
          {m.monthlyBreakEvenJobs === null ? (
            <>
              With nothing kept after variable costs, no number of extra jobs
              covers the {fee} monthly fee.
            </>
          ) : (
            <>
              <strong>
                {m.monthlyBreakEvenJobs} extra completed{" "}
                {plural(m.monthlyBreakEvenJobs, "job", "jobs")} a month
              </strong>{" "}
              {plural(m.monthlyBreakEvenJobs, "covers", "cover")} the {fee}{" "}
              monthly fee.{" "}
              <strong>{m.firstMonthBreakEvenJobs} in the first month</strong>{" "}
              also {plural(m.firstMonthBreakEvenJobs, "covers", "cover")} the
              one-time {setup} setup.
              {m.monthlyBreakEvenBeyondStake ? (
                <>
                  {" "}
                  Even the monthly figure is more than the {jobs(
                    m.jobsAtStake,
                  )}{" "}
                  jobs at stake at these numbers.
                </>
              ) : m.firstMonthBreakEvenBeyondStake ? (
                <>
                  {" "}
                  The first-month figure is more than the {jobs(
                    m.jobsAtStake,
                  )}{" "}
                  jobs at stake at these numbers.
                </>
              ) : null}
            </>
          )}
        </p>
        {!compact && (
          <Link
            href="/contact"
            className={`wh-btn wh-btn--primary ${styles.cta}`}
          >
            Stop missing these calls
          </Link>
        )}
      </div>

      <div
        className={styles.cases}
        role="group"
        aria-labelledby={`${id}-cases`}
      >
        <p className={styles.casesTitle} id={`${id}-cases`}>
          Your low, base and high cases
        </p>
        <p className={styles.casesIntro}>
          Enter the extra completed jobs a month you think answering these calls
          could add. These are your assumptions, not a forecast or a promise.
        </p>
        <div className={styles.caseGrid}>
          {SCENARIOS.map((key) => {
            const s = m.scenarios[key];
            const inputId = `${id}-${key}`;
            return (
              <div
                key={key}
                className={styles.case}
                role="group"
                aria-labelledby={`${inputId}-title`}
                data-case={key}
              >
                <p className={styles.caseTitle} id={`${inputId}-title`}>
                  {CASE_LABELS[key]}
                </p>
                <label
                  className={styles.caseLabel}
                  htmlFor={inputId}
                  id={`${inputId}-label`}
                >
                  Extra completed jobs a month
                </label>
                <input
                  id={inputId}
                  aria-labelledby={`${inputId}-title ${inputId}-label`}
                  className={styles.caseInput}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={999}
                  step={1}
                  value={extraJobs[key]}
                  onChange={(e) => setCase(key)(e.target.value)}
                />
                {s.capped && (
                  <p className={styles.caseNote} data-roi="capped">
                    Only {jobs(m.jobsAtStake)} jobs are at stake at these
                    numbers, so {jobs(m.jobsAtStake)} are counted.
                  </p>
                )}
                {s.invalid && (
                  <p className={styles.caseNote} data-roi="invalid">
                    Not a number of jobs, so 0 is counted.
                  </p>
                )}
                <dl className={styles.figures}>
                  <div>
                    <dt>Kept after variable costs</dt>
                    <dd data-roi="contribution">{cad(s.contribution)}/mo</dd>
                  </div>
                  <div>
                    <dt>Each month, after the {fee} fee</dt>
                    <dd data-roi="monthly" className={tone(s.monthlyNet)}>
                      {signedCad(s.monthlyNet)}
                    </dd>
                  </div>
                  <div>
                    <dt>First month, also after the {setup} setup</dt>
                    <dd
                      data-roi="first-month"
                      className={tone(s.firstMonthNet)}
                    >
                      {signedCad(s.firstMonthNet)}
                    </dd>
                  </div>
                </dl>
              </div>
            );
          })}
        </div>
        <p className={styles.fine}>
          AI Receptionist fees as displayed: {setup} one-time setup, then {fee}{" "}
          a month. Missed-call text-back (
          {cad(OFFER.missedCallTextBack.monthly)} a month) is a separate service
          and is not part of this math. Amounts are rounded to the dollar.
        </p>
      </div>
    </div>
  );
};

function Control({ label, hint, valueText, min, max, step, raw, onChange }) {
  const id = useId();
  const pct = ((raw - min) / (max - min)) * 100;
  return (
    <div className={styles.control}>
      <div className={styles.labelRow}>
        <label className={styles.label} htmlFor={id}>
          {label}
        </label>
        <span className={styles.val} aria-hidden="true">
          {valueText}
        </span>
      </div>
      {hint && (
        <p className={styles.hint} id={`${id}-hint`}>
          {hint}
        </p>
      )}
      <input
        id={id}
        type="range"
        className={styles.range}
        min={min}
        max={max}
        step={step}
        value={raw}
        aria-valuetext={valueText}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{
          background: `linear-gradient(90deg, var(--wh-accent) ${pct}%, var(--wh-border) ${pct}%)`,
        }}
      />
    </div>
  );
}

export default RoiCalculator;
