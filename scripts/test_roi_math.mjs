import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { roiModel, cad, signedCad, jobs } from "../src/lib/roiMath.mjs";

// Displayed AI Receptionist fees (src/lib/business.js OFFER.aiReceptionist).
const FEES = { monthlyFee: 397, setupFee: 997 };
const START = { jobValue: 500, callsMissedPerWeek: 10, closeRatePct: 40, contributionPct: 40, ...FEES };
const model = (over = {}, extraJobs = {}) => roiModel({ ...START, ...over, extraJobs });
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-6, `${label}: ${actual} != ${expected}`);
const shown = (s) => [cad(s.contribution), signedCad(s.monthlyNet), signedCad(s.firstMonthNet)];

const SCENARIOS = [
  ["01 worked example: a C$500 job at 40% keeps C$200", () => {
    const m = model();
    assert.equal(m.contributionPerJob, 200);
    assert.equal(cad(m.contributionPerJob), "C$200");
    assert.equal(m.monthlyBreakEvenJobs, 2);
    assert.equal(m.firstMonthBreakEvenJobs, 7);
  }],
  ["02 two extra jobs give +C$3 every month", () => {
    const s = model({}, { base: 2 }).scenarios.base;
    assert.equal(s.monthlyNet, 3);
    assert.deepEqual(shown(s), ["C$400", "+C$3", "\u2212C$994"]);
  }],
  ["03 seven extra jobs give +C$6 in month one", () => {
    const s = model({}, { high: 7 }).scenarios.high;
    assert.equal(s.firstMonthNet, 6);
    assert.deepEqual(shown(s), ["C$1,400", "+C$1,003", "+C$6"]);
  }],
  ["04 no extra jobs is an honest loss of both fees", () => {
    assert.deepEqual(shown(model({}, { low: 0 }).scenarios.low), ["C$0", "\u2212C$397", "\u2212C$1,394"]);
  }],
  ["05 one job is short of monthly break-even", () => {
    assert.deepEqual(shown(model({}, { base: 1 }).scenarios.base), ["C$200", "\u2212C$197", "\u2212C$1,194"]);
  }],
  ["06 six jobs cover the month but not the setup", () => {
    assert.deepEqual(shown(model({}, { base: 6 }).scenarios.base), ["C$1,200", "+C$803", "\u2212C$194"]);
  }],
  ["07 starting opportunity: 10 calls a week at 40% on a C$500 job", () => {
    const m = model();
    near(m.missedCallsPerMonth, 43.3, "missed calls");
    near(m.jobsAtStake, 17.32, "jobs at stake");
    near(m.revenueAtStake, 8660, "revenue at stake");
    assert.equal(cad(m.revenueAtStake), "C$8,660");
    assert.equal(jobs(m.jobsAtStake), "17.3");
  }],
  ["08 zero calls missed: nothing at stake and every case capped to zero", () => {
    const m = model({ callsMissedPerWeek: 0 }, { low: 0, base: 2, high: 7 });
    assert.equal(m.revenueAtStake, 0);
    assert.equal(m.scenarios.low.capped, false);
    assert.equal(m.scenarios.base.capped, true);
    assert.equal(m.scenarios.high.counted, 0);
    assert.deepEqual(shown(m.scenarios.high), ["C$0", "\u2212C$397", "\u2212C$1,394"]);
    assert.equal(m.monthlyBreakEvenBeyondStake, true);
  }],
  ["09 zero close rate: nothing at stake", () => {
    const m = model({ closeRatePct: 0 }, { base: 2 });
    assert.equal(m.jobsAtStake, 0);
    assert.equal(cad(m.revenueAtStake), "C$0");
    assert.equal(m.scenarios.base.counted, 0);
  }],
  ["10 nothing kept after variable costs: break-even is unreachable", () => {
    const m = model({ contributionPct: 0 }, { base: 2 });
    assert.equal(m.contributionPerJob, 0);
    assert.equal(m.monthlyBreakEvenJobs, null);
    assert.equal(m.firstMonthBreakEvenJobs, null);
    assert.equal(m.monthlyBreakEvenBeyondStake, true);
    assert.deepEqual(shown(m.scenarios.base), ["C$0", "\u2212C$397", "\u2212C$1,394"]);
  }],
  ["11 cases above the jobs at stake are capped and say so", () => {
    const m = model({ callsMissedPerWeek: 1 }, { base: 2, high: 7 });
    near(m.jobsAtStake, 1.732, "jobs at stake");
    assert.equal(jobs(m.jobsAtStake), "1.7");
    assert.equal(m.scenarios.base.capped, true);
    near(m.scenarios.base.counted, 1.732, "counted");
    assert.deepEqual(shown(m.scenarios.base), ["C$346", "\u2212C$51", "\u2212C$1,048"]);
    assert.deepEqual(shown(m.scenarios.high), shown(m.scenarios.base));
    assert.equal(m.monthlyBreakEvenBeyondStake, true);
  }],
  ["12 exact monthly break-even shows C$0 with no sign", () => {
    const m = model({ jobValue: 397, contributionPct: 100 }, { base: 1 });
    assert.equal(m.monthlyBreakEvenJobs, 1);
    assert.equal(m.firstMonthBreakEvenJobs, 4);
    assert.deepEqual(shown(m.scenarios.base), ["C$397", "C$0", "\u2212C$997"]);
  }],
  ["13 exact first-month break-even shows C$0 with no sign", () => {
    const m = model({ jobValue: 697, contributionPct: 100 }, { base: 2 });
    assert.equal(m.monthlyBreakEvenJobs, 1);
    assert.equal(m.firstMonthBreakEvenJobs, 2);
    assert.deepEqual(shown(m.scenarios.base), ["C$1,394", "+C$997", "C$0"]);
  }],
  ["14 a half-dollar contribution rounds up despite binary noise", () => {
    const m = model({ jobValue: 550, contributionPct: 35 }, { base: 2, high: 7 });
    assert.equal(cad(m.contributionPerJob), "C$193");
    assert.equal(m.monthlyBreakEvenJobs, 3);
    assert.equal(m.firstMonthBreakEvenJobs, 8);
    assert.deepEqual(shown(m.scenarios.base), ["C$385", "\u2212C$12", "\u2212C$1,009"]);
    assert.deepEqual(shown(m.scenarios.high), ["C$1,348", "+C$951", "\u2212C$46"]);
  }],
  ["15 small job, thin margin: break-even is beyond the jobs at stake", () => {
    const m = model({ jobValue: 100, contributionPct: 5 }, { base: 2 });
    assert.equal(m.monthlyBreakEvenJobs, 80);
    assert.equal(m.firstMonthBreakEvenJobs, 279);
    assert.equal(m.monthlyBreakEvenBeyondStake, true);
    assert.deepEqual(shown(m.scenarios.base), ["C$10", "\u2212C$387", "\u2212C$1,384"]);
  }],
  ["16 large job, high margin: one job covers the month and the setup", () => {
    const m = model({ jobValue: 5000, contributionPct: 90 }, { base: 2 });
    assert.equal(m.monthlyBreakEvenJobs, 1);
    assert.equal(m.firstMonthBreakEvenJobs, 1);
    assert.equal(m.firstMonthBreakEvenBeyondStake, false);
    assert.deepEqual(shown(m.scenarios.base), ["C$9,000", "+C$8,603", "+C$7,606"]);
  }],
  ["17 every slider at its maximum", () => {
    const m = model({ jobValue: 5000, callsMissedPerWeek: 50, closeRatePct: 90 });
    near(m.jobsAtStake, 194.85, "jobs at stake");
    assert.equal(jobs(m.jobsAtStake), "194.9");
    assert.equal(cad(m.revenueAtStake), "C$974,250");
  }],
  ["18 a fractional case counts as entered", () => {
    assert.deepEqual(shown(model({}, { base: "2.5" }).scenarios.base), ["C$500", "+C$103", "\u2212C$894"]);
  }],
  ["19 a blank case counts as zero without a warning", () => {
    const s = model({}, { base: "" }).scenarios.base;
    assert.equal(s.invalid, false);
    assert.deepEqual(shown(s), ["C$0", "\u2212C$397", "\u2212C$1,394"]);
  }],
  ["20 a negative case counts as zero and is flagged", () => {
    const s = model({}, { base: "-3" }).scenarios.base;
    assert.equal(s.invalid, true);
    assert.equal(s.counted, 0);
    assert.equal(signedCad(s.monthlyNet), "\u2212C$397");
  }],
  ["21 a non-numeric case counts as zero and is flagged", () => {
    const s = model({}, { base: "abc" }).scenarios.base;
    assert.equal(s.invalid, true);
    assert.equal(s.counted, 0);
  }],
  ["22 out-of-range percentages are clamped to 0-100", () => {
    const m = model({ closeRatePct: 150, contributionPct: -20 });
    near(m.jobsAtStake, 43.3, "jobs at stake at 100% close");
    assert.equal(m.contributionPerJob, 0);
    assert.equal(m.monthlyBreakEvenJobs, null);
  }],
  ["23 a non-numeric job value is treated as zero", () => {
    const m = model({ jobValue: "x" }, { base: 2 });
    assert.equal(m.revenueAtStake, 0);
    assert.equal(m.contributionPerJob, 0);
    assert.equal(signedCad(m.scenarios.base.monthlyNet), "\u2212C$397");
  }],
  ["24 with no fees, break-even is zero jobs", () => {
    const m = roiModel({ ...START, monthlyFee: 0, setupFee: 0, extraJobs: { base: 0 } });
    assert.equal(m.monthlyBreakEvenJobs, 0);
    assert.equal(m.firstMonthBreakEvenJobs, 0);
    assert.deepEqual(shown(m.scenarios.base), ["C$0", "C$0", "C$0"]);
  }],
  ["25 fees are the displayed AI Receptionist prices; C$197 never enters the math", () => {
    const business = readFileSync(new URL("../src/lib/business.js", import.meta.url), "utf8");
    assert.match(business, /aiReceptionist:\s*\{\s*setup:\s*997,\s*monthly:\s*397\s*\}/);
    assert.match(business, /missedCallTextBack:\s*\{\s*monthly:\s*197\s*\}/);
    const math = readFileSync(new URL("../src/lib/roiMath.mjs", import.meta.url), "utf8");
    assert.doesNotMatch(readFileSync(new URL("../src/lib/recoveryBaseline.mjs", import.meta.url), "utf8"), /\b(197|397|997|1394)\b/);
    assert.doesNotMatch(math, /\b(197|397|997|1394)\b/, "the model must take fees as inputs");
    const calc = readFileSync(new URL("../src/components/sections/new/RoiCalculator.js", import.meta.url), "utf8");
    assert.match(calc, /monthlyCost = OFFER\.aiReceptionist\.monthly,\s+setupCost = OFFER\.aiReceptionist\.setup/);
    assert.doesNotMatch(calc, /missedCallTextBack\.monthly[^)]*\)\s*[-+*/]/, "C$197 is only displayed, never computed");
    for (const page of ["../src/app/roi/page.js", "../src/app/ai-receptionist/page.js"]) {
      assert.match(readFileSync(new URL(page, import.meta.url), "utf8"), /<RoiCalculator monthlyCost=\{monthly\} setupCost=\{setup\} \/>/, page);
    }
  }],
  ["26 display formatting: signs, zero, thousands and job counts", () => {
    assert.equal(signedCad(3), "+C$3");
    assert.equal(signedCad(-397), "\u2212C$397");
    assert.equal(signedCad(0), "C$0");
    assert.equal(signedCad(-0.4), "C$0");
    assert.equal(signedCad(-0.5), "C$0");
    assert.equal(signedCad(0.5), "+C$1");
    assert.equal(cad(-1394), "C$1,394");
    assert.equal(jobs(2), "2");
    assert.equal(jobs(16.96), "17");
    assert.equal(jobs(0), "0");
  }],
];

for (const [name, run] of SCENARIOS) test(name, run);
test("at least 20 named calculation scenarios", () => assert.ok(SCENARIOS.length >= 20));
