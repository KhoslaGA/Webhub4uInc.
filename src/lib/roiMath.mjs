// Missed-call ROI model. Three separate things, never blended:
//  1. Opportunity: job revenue tied to missed calls at the visitor's close
//     rate. Revenue at stake, before costs; not a forecast of recovery.
//  2. Extra completed jobs: the visitor's own low/base/high assumption, never
//     more than the jobs at stake.
//  3. Contribution: what those jobs keep after variable costs, set against
//     the displayed AI Receptionist fees (monthly, plus setup in month one).
// No input is a promise of results; every number comes from the visitor.

export const WEEKS_PER_MONTH = 4.33;
export const SCENARIOS = ["low", "base", "high"];

const clamp = (value, min = 0, max = Infinity) => {
  const n = typeof value === "string" && value.trim() === "" ? 0 : Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};

// Smallest whole number of jobs whose contribution covers `cost`; null when
// no number of jobs can (nothing is kept per job).
const jobsToCover = (cost, perJob) => (perJob > 0 ? Math.max(0, Math.ceil(cost / perJob - 1e-9)) : null);

export function roiModel({ jobValue, callsMissedPerWeek, closeRatePct, contributionPct, monthlyFee, setupFee, extraJobs = {} }) {
  const value = clamp(jobValue);
  const close = clamp(closeRatePct, 0, 100) / 100;
  const kept = clamp(contributionPct, 0, 100) / 100;
  const monthly = clamp(monthlyFee);
  const setup = clamp(setupFee);

  const missedCallsPerMonth = clamp(callsMissedPerWeek) * WEEKS_PER_MONTH;
  const jobsAtStake = missedCallsPerMonth * close;
  const revenueAtStake = jobsAtStake * value;
  const contributionPerJob = value * kept;
  const monthlyBreakEvenJobs = jobsToCover(monthly, contributionPerJob);
  const firstMonthBreakEvenJobs = jobsToCover(monthly + setup, contributionPerJob);

  const scenarios = {};
  for (const key of SCENARIOS) {
    const raw = extraJobs[key];
    const parsed = raw === undefined || raw === null || String(raw).trim() === "" ? 0 : Number(raw);
    const valid = Number.isFinite(parsed) && parsed >= 0;
    const entered = valid ? parsed : 0;
    const counted = Math.min(entered, jobsAtStake);
    const contribution = counted * contributionPerJob;
    scenarios[key] = {
      entered,
      counted,
      // More than the missed calls could produce at this close rate.
      capped: entered > jobsAtStake,
      // Negative or not a number: counted as zero.
      invalid: !valid,
      contribution,
      monthlyNet: contribution - monthly,
      firstMonthNet: contribution - monthly - setup,
    };
  }

  return {
    monthlyFee: monthly,
    setupFee: setup,
    missedCallsPerMonth,
    jobsAtStake,
    revenueAtStake,
    contributionPerJob,
    monthlyBreakEvenJobs,
    firstMonthBreakEvenJobs,
    // Break-even needs more jobs than the missed calls could produce.
    monthlyBreakEvenBeyondStake: monthlyBreakEvenJobs === null || monthlyBreakEvenJobs > jobsAtStake,
    firstMonthBreakEvenBeyondStake: firstMonthBreakEvenJobs === null || firstMonthBreakEvenJobs > jobsAtStake,
    scenarios,
  };
}

// Whole Canadian dollars, rounded via cents so binary noise (550 × 0.35 =
// 192.4999…) cannot flip a half dollar. Negatives use a true minus sign; a
// result that rounds to zero is shown as C$0 with no sign.
const dollars = (n) => Math.round(Math.round(n * 100) / 100);
export const cad = (n) => "C$" + Math.abs(dollars(n)).toLocaleString("en-CA");
export const signedCad = (n) => {
  const r = dollars(n);
  if (r > 0) return "+" + cad(r);
  if (r < 0) return "\u2212" + cad(r);
  return cad(0);
};
// Job counts to one decimal (via hundredths, like dollars); whole numbers
// drop the ".0".
export const jobs = (n) => {
  const tenths = Math.round(Math.round(n * 100) / 10) / 10;
  return Number.isInteger(tenths) ? String(tenths) : tenths.toFixed(1);
};
