import { test } from "node:test";
import assert from "node:assert/strict";
import { baseline } from "../src/lib/recoveryBaseline.mjs";
const values = {
  count: 14,
  value: 500,
  cost: 300,
  close: 50,
  low: 0,
  base: 40,
  high: 100,
};
const estimate = (patch = {}) => baseline({ ...values, ...patch }, 397, 997);
test("incomplete entries have no figures, zero is a valid count", () => {
  for (const key in values)
    assert.deepEqual(estimate({ [key]: "" }), { pending: true });
  assert.equal(estimate({ count: 0 }).cases[2].first, -1394);
});
test("reject fractional people, invalid money, reversed cases and percentages out of range", () => {
  for (const patch of [
    { count: 1.5 },
    { count: -1 },
    { value: "NaN" },
    { cost: "2.345" },
    { low: 41 },
    { high: 101 },
    { close: 110 },
    { base: -3 },
  ])
    assert.ok(estimate(patch).error);
});
test("apply recovery and close once without early rounding", () => {
  const r = estimate();
  assert.equal(r.margin, 200);
  assert.equal(r.monthlyJobs, 2);
  assert.equal(r.firstJobs, 7);
  assert.ok(Math.abs(r.cases[1].jobs - 365 / 60) < 1e-10);
  assert.equal(r.cases[1].first.toFixed(2), "-177.33");
  assert.equal(r.cases[2].jobs, r.possible);
  assert.equal(estimate({ close: 0 }).cases[1].net, -397);
});
test("losing money per job increases losses and cannot cover positive fees", () => {
  for (const cost of [500, 510]) {
    const r = estimate({ cost });
    assert.equal(r.monthlyJobs, null);
    assert.equal(r.firstJobs, null);
    assert.equal(r.cases[2].net <= -397, true);
  }
  assert.equal(estimate({ cost: 510 }).cases[1].net.toFixed(2), "-457.83");
});
test("whole job threshold respects cents and first-month setup", () => {
  assert.equal(estimate({ value: 300, cost: 101.5 }).monthlyJobs, 2);
  assert.equal(estimate({ value: 300, cost: 101.51 }).monthlyJobs, 3);
  assert.equal(baseline(values, 0, 0).firstJobs, 0);
});
