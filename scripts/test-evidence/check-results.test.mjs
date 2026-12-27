/**
 * The checker's own tests. Offline: `node --test "scripts/test-evidence/*.test.mjs"`.
 * Every case ID, run and revision below is invented.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkEvidence, normalizeStatus, renderText, validateDeclared } from "./check-results.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const REV = "tree:1111111111111111111111111111111111111111";
const ENV = { key: "node22", facts: { nodeMajor: 22 } };
const declared = (ids = ["T-A-01", "T-A-02", "T-A-03"], over = {}) => ({ schema: "test-evidence/declared/v1", suite: "unit", evidenceKind: "actual", environments: [{ key: "node22", facts: { nodeMajor: 22 } }], cases: ids.map((id) => ({ id })), ...over });
const result = (id, status = "passed", over = {}) => ({ id, status, ...over });
const run = (results, over = {}) => ({ run: "r1", revision: REV, environment: ENV, results, ...over });
const observed = (runs, over = {}) => ({ schema: "test-evidence/observed/v1", suite: "unit", evidenceKind: "actual", runs, ...over });
const check = (d, o, options = { expectRevision: REV }) => checkEvidence(d, o, options);
const classes = (report) => report.findings.map((f) => `${f.class}${f.id ? `:${f.id}` : ""}`).sort();
const statusOf = (report, id, environment = "node22") => report.cases.find((c) => c.id === id && c.environment === environment)?.status;

test("every declared case passed once on the expected revision: COMPLETE, exit 0", () => {
  const r = check(declared(), observed([run([result("T-A-01"), result("T-A-02"), result("T-A-03")])]));
  assert.deepEqual([r.verdict, r.exitCode, r.findings], ["COMPLETE", 0, []]);
  assert.equal(r.totals.passed, 3);
  assert.match(r.coverageClaim, /the 3 declared case\(s\) in 1 environment\(s\) on tree:1111/);
});

test("totals match, evidence does not: a case that never ran hidden by a case that ran twice", () => {
  const r = check(declared(), observed([run([result("T-A-01"), result("T-A-01"), result("T-A-03")])]));
  assert.equal(r.totals.requiredResults, r.totals.observedResults);
  assert.deepEqual([r.verdict, r.exitCode], ["INCOMPLETE", 1]);
  assert.deepEqual(classes(r), ["duplicate:T-A-01", "missing:T-A-02"]);
  assert.match(renderText(r), /the totals match and the evidence does not/);
});

test("totals match, evidence does not: a declared case replaced by one nobody declared", () => {
  const r = check(declared(), observed([run([result("T-A-01"), result("T-A-02"), result("T-Z-99")])]));
  assert.equal(r.totals.requiredResults, r.totals.observedResults);
  assert.deepEqual(classes(r), ["missing:T-A-03", "unexpected:T-Z-99"]);
  assert.equal(r.exitCode, 1);
});

test("totals match, all passed, wrong code: results from another revision are not evidence", () => {
  const r = check(declared(), observed([run([result("T-A-01"), result("T-A-02"), result("T-A-03")], { revision: "tree:2222222222222222222222222222222222222222" })]));
  assert.deepEqual([r.verdict, r.exitCode, r.totals.passed, r.totals.wrongRevision], ["INCOMPLETE", 1, 0, 3]);
  assert.deepEqual(classes(r), ["wrong_revision"]);
  assert.equal(statusOf(r, "T-A-02"), "wrong_revision");
});

test("a failure is not rescued by a retry made on other code", () => {
  const r = check(declared(["T-A-01"]), observed([run([result("T-A-01", "failed")]), run([result("T-A-01")], { run: "r2", retryOf: "r1", revision: "tree:2222222222222222222222222222222222222222" })]));
  assert.equal(statusOf(r, "T-A-01"), "failed");
  assert.deepEqual(classes(r), ["failed:T-A-01", "wrong_revision"]);
});

test("failed and skipped are named, and a skipped case is never counted as evidence", () => {
  const r = check(declared(), observed([run([result("T-A-01", "failed"), result("T-A-02", "skipped"), result("T-A-03", "pending")])]));
  assert.deepEqual(classes(r), ["failed:T-A-01", "skipped:T-A-02", "skipped:T-A-03"]);
  assert.deepEqual([r.totals.failed, r.totals.skipped, r.totals.passed, r.exitCode], [1, 2, 0, 1]);
});

test("a status the checker does not know never counts as a pass", () => {
  assert.equal(normalizeStatus("flaky"), "unknown");
  assert.equal(normalizeStatus(undefined), "unknown");
  const r = check(declared(["T-A-01"]), observed([run([result("T-A-01", "flaky")])]));
  assert.deepEqual([classes(r), r.exitCode, r.totals.passed], [["unknown_status:T-A-01"], 1, 0]);
});

test("the last attempt decides: passed then failed is failed", () => {
  const r = check(declared(["T-A-01"]), observed([run([result("T-A-01", "failed", { attempts: ["passed", "failed"] })])]));
  assert.equal(statusOf(r, "T-A-01"), "failed");
});

test("a pass after a failure is a finding by default, and reported without blocking only when the declared policy says so", () => {
  const o = observed([run([result("T-A-01", "passed", { attempts: ["failed", "passed"] })])]);
  const strict = check(declared(["T-A-01"]), o);
  assert.deepEqual([strict.verdict, strict.exitCode, classes(strict)], ["INCOMPLETE", 1, ["passed_on_retry:T-A-01"]]);
  const lenient = check(declared(["T-A-01"], { policy: { passOnRetry: "report" } }), o);
  assert.deepEqual([lenient.verdict, lenient.exitCode, classes(lenient), lenient.totals.blockingFindings], ["COMPLETE", 0, ["passed_on_retry:T-A-01"], 0]);
});

test("a second run of a case is a duplicate unless it is declared as a retry of the first, in the same environment", () => {
  const twice = [run([result("T-A-01", "failed")]), run([result("T-A-01")], { run: "r2" })];
  assert.deepEqual(classes(check(declared(["T-A-01"]), observed(twice))), ["duplicate:T-A-01"]);
  const linked = [twice[0], { ...twice[1], retryOf: "r1" }];
  assert.deepEqual(classes(check(declared(["T-A-01"]), observed(linked))), ["passed_on_retry:T-A-01"]);
  const chained = [...linked, run([result("T-A-01")], { run: "r3", retryOf: "r2" })];
  assert.deepEqual(classes(check(declared(["T-A-01"]), observed(chained))), ["passed_on_retry:T-A-01"]);
  const forward = [{ ...twice[0], retryOf: "r2" }, twice[1]];
  assert.ok(classes(check(declared(["T-A-01"]), observed(forward))).includes("invalid_retry_link"));
});

test("environments are part of a case's identity: desktop twice does not stand in for mobile", () => {
  const d = declared(["T-A-01"], { environments: [{ key: "desktop", facts: { viewport: "1440x900" } }, { key: "mobile", facts: { viewport: "390x844" } }] });
  const desktop = { key: "desktop", facts: { viewport: "1440x900" } };
  const r = check(d, observed([run([result("T-A-01")], { environment: desktop }), run([result("T-A-01")], { run: "r2", environment: desktop })]));
  assert.equal(r.totals.requiredResults, r.totals.observedResults);
  assert.deepEqual(classes(r), ["duplicate:T-A-01", "missing:T-A-01"]);
  assert.deepEqual([statusOf(r, "T-A-01", "desktop"), statusOf(r, "T-A-01", "mobile")], ["duplicate", "missing"]);
  const crossed = check(d, observed([run([result("T-A-01")], { environment: desktop }), run([result("T-A-01")], { run: "r2", retryOf: "r1", environment: { key: "mobile", facts: { viewport: "390x844" } } })]));
  assert.ok(classes(crossed).includes("invalid_retry_link"));
});

test("a case declared for one environment and observed in another is unexpected there", () => {
  const d = declared(["T-A-01"], { environments: [{ key: "desktop" }, { key: "mobile" }], cases: [{ id: "T-A-01", environments: ["desktop"] }] });
  const r = check(d, observed([run([result("T-A-01")], { environment: { key: "desktop", facts: {} } }), run([result("T-A-01")], { run: "r2", environment: { key: "mobile", facts: {} } })]));
  assert.deepEqual(classes(r), ["unexpected:T-A-01"]);
  assert.equal(r.findings[0].detail, "the case is declared, but not for this environment");
});

test("a run in an undeclared environment, or whose measured facts differ, is not evidence", () => {
  const elsewhere = check(declared(["T-A-01"]), observed([run([result("T-A-01")], { environment: { key: "node20", facts: { nodeMajor: 20 } } })]));
  assert.deepEqual(classes(elsewhere), ["missing:T-A-01", "unexpected:T-A-01", "unexpected_environment"]);
  const drifted = check(declared(["T-A-01"]), observed([run([result("T-A-01")], { environment: { key: "node22", facts: { nodeMajor: 20 } } })]));
  assert.deepEqual([classes(drifted), statusOf(drifted, "T-A-01"), drifted.totals.passed], [["wrong_environment"], "wrong_environment", 0]);
});

test("a fact required at check time must have been measured: absent is not assumed", () => {
  const o = observed([run([result("T-A-01")])]);
  const r = check(declared(["T-A-01"]), o, { expectRevision: REV, requireFacts: { network: "loopback-only" } });
  assert.deepEqual([classes(r), r.exitCode], [["wrong_environment"], 1]);
  assert.match(r.findings[0].detail, /measured nothing/);
  const measured = observed([run([result("T-A-01")], { environment: { key: "node22", facts: { nodeMajor: 22, network: "loopback-only" } } })]);
  assert.equal(check(declared(["T-A-01"]), measured, { expectRevision: REV, requireFacts: { network: "loopback-only" } }).exitCode, 0);
});

test("a result with no case ID is named, never dropped", () => {
  const r = check(declared(["T-A-01"]), observed([run([result("T-A-01"), { id: null, status: "passed", title: "a test nobody named" }])]));
  assert.deepEqual([classes(r), r.exitCode], [["unidentified"], 1]);
});

test("an ID that now names a different test is a finding", () => {
  const d = declared([], { cases: [{ id: "T-A-01", title: "the declared title" }] });
  const r = check(d, observed([run([result("T-A-01", "passed", { title: "another test under the same ID" })])]));
  assert.deepEqual([classes(r), r.exitCode], [["title_mismatch:T-A-01"], 1]);
});

test("a declared list that names a case twice, and evidence for another suite, are findings", () => {
  const twice = check(declared(["T-A-01", "T-A-01"]), observed([run([result("T-A-01")])]));
  assert.deepEqual(classes(twice), ["declared_duplicate:T-A-01"]);
  const other = check(declared(["T-A-01"]), observed([run([result("T-A-01")])], { suite: "another-suite" }));
  assert.deepEqual(classes(other), ["suite_mismatch"]);
});

test("DID NOT RUN is never a pass: no expected revision, nothing observed, or an unusable file", () => {
  const good = observed([run([result("T-A-01")])]);
  for (const r of [
    checkEvidence(declared(["T-A-01"]), good, {}),
    check(declared(["T-A-01"]), observed([])),
    check(declared(["T-A-01"]), observed([run([])])),
    check({ ...declared(["T-A-01"]), schema: "something-else" }, good),
    check(declared([]), good),
    check(declared(["T-A-01"]), { ...good, runs: "none" }),
    check(declared(["T-A-01"]), observed([run([{ id: "T-A-01" }])])),
  ]) {
    assert.deepEqual([r.verdict, r.exitCode, r.cases], ["DID_NOT_RUN", 2, []]);
    assert.match(renderText(r), /^CHECK_STATUS did-not-run /);
  }
});

test("sample evidence can never read as actual: IDs, notice, verdict and every rendering say SAMPLE", () => {
  const sample = declared(["SAMPLE-X-01"], { evidenceKind: "sample", notice: "SAMPLE. Invented." });
  const o = observed([run([result("SAMPLE-X-01")])], { evidenceKind: "sample", notice: "SAMPLE. Invented." });
  const r = check(sample, o);
  assert.deepEqual([r.verdict, r.exitCode], ["SAMPLE_CONSISTENT", 0]);
  assert.match(r.coverageClaim, /^none: SAMPLE evidence/);
  const lines = renderText(r).trimEnd().split("\n");
  assert.match(lines[0], /^SAMPLE EVIDENCE\..*NOT coverage/);
  assert.match(lines.at(-1), /^Notice: SAMPLE\./);
  assert.ok(!renderText(r).includes("COMPLETE\n") && !/verdict=COMPLETE/.test(renderText(r)));

  // A sample case must be named as one; an "actual" list may not contain one; a sample needs its notice.
  assert.match(validateDeclared(declared(["X-01"], { evidenceKind: "sample", notice: "SAMPLE." })).join(" "), /must start with SAMPLE-/);
  assert.match(validateDeclared(declared(["SAMPLE-X-01"])).join(" "), /is a sample ID in evidence declared as actual/);
  assert.match(validateDeclared(declared(["SAMPLE-X-01"], { evidenceKind: "sample" })).join(" "), /must carry a notice/);
  assert.equal(check(declared(["SAMPLE-X-01"]), o).exitCode, 2);

  // Sample results offered against an actual list, and the reverse, are findings.
  const relabelled = check(declared(["X-01"]), observed([run([result("X-01")])], { evidenceKind: "sample", notice: "SAMPLE." }));
  assert.deepEqual([relabelled.verdict, classes(relabelled)], ["INCOMPLETE", ["evidence_kind_mismatch"]]);
  const reversed = check(sample, observed([run([result("SAMPLE-X-01")])]));
  assert.deepEqual([reversed.verdict, classes(reversed)], ["SAMPLE_INCONSISTENT", ["evidence_kind_mismatch"]]);
});

test("the three-site SAMPLE files: the consistent one reports its retries; the other has the same totals and nine findings", () => {
  const read = (name) => JSON.parse(readFileSync(join(here, "samples/site-retry", name), "utf8"));
  const d = read("declared.json");
  const options = { expectRevision: "sample:not-a-real-revision" };
  assert.deepEqual(d.cases.map((c) => c.id.slice(0, 9)).filter((v, i, a) => a.indexOf(v) === i), ["SAMPLE-TR", "SAMPLE-LR", "SAMPLE-HR"]);
  assert.deepEqual(d.environments.map((e) => e.key), ["desktop-1440", "mobile-390"]);

  const ok = checkEvidence(d, read("observed.consistent.json"), options);
  assert.deepEqual([ok.verdict, ok.exitCode, ok.totals.passed, ok.totals.passedOnRetry, ok.totals.blockingFindings], ["SAMPLE_CONSISTENT", 0, 22, 2, 0]);
  assert.deepEqual(classes(ok), ["passed_on_retry:SAMPLE-HR-02", "passed_on_retry:SAMPLE-LR-02"]);

  const bad = checkEvidence(d, read("observed.inconsistent-same-totals.json"), options);
  assert.deepEqual([bad.totals.requiredResults, bad.totals.observedResults], [24, 24]);
  assert.deepEqual([bad.verdict, bad.exitCode], ["SAMPLE_INCONSISTENT", 1]);
  assert.deepEqual(classes(bad), ["duplicate:SAMPLE-TR-02", "failed:SAMPLE-HR-02", "failed:SAMPLE-LR-02", "missing:SAMPLE-HR-04", "missing:SAMPLE-HR-04", "missing:SAMPLE-LR-04", "skipped:SAMPLE-TR-04", "unexpected:SAMPLE-LR-99", "wrong_revision"]);
  for (const report of [ok, bad]) assert.match(renderText(report), /^SAMPLE EVIDENCE\./);
});

test("the command line: exit 0 clean, 1 on findings, 2 when it did not run, and the report is written", () => {
  const dir = mkdtempSync(join(tmpdir(), "check-results-test-"));
  try {
    const write = (name, value) => { const p = join(dir, name); writeFileSync(p, typeof value === "string" ? value : JSON.stringify(value)); return p; };
    const d = write("declared.json", declared(["T-A-01", "T-A-02"]));
    const clean = write("clean.json", observed([run([result("T-A-01"), result("T-A-02")])]));
    const dirty = write("dirty.json", observed([run([result("T-A-01"), result("T-A-01")])]));
    const cli = (...args) => spawnSync(process.execPath, [join(here, "check-results.mjs"), ...args], { encoding: "utf8" });
    const report = join(dir, "report.json");

    const pass = cli("--declared", d, "--observed", clean, "--expect-revision", REV, "--report", report, "--text", join(dir, "report.txt"));
    assert.equal(pass.status, 0);
    assert.match(pass.stdout, /^CHECK_STATUS ran suite=unit kind=actual expected=tree:1111\S* verdict=COMPLETE/);
    assert.equal(JSON.parse(readFileSync(report, "utf8")).verdict, "COMPLETE");
    assert.equal(readFileSync(join(dir, "report.txt"), "utf8"), pass.stdout);

    const fail = cli("--declared", d, "--observed", dirty, "--expect-revision", REV);
    assert.equal(fail.status, 1);
    assert.match(fail.stdout, /duplicate T-A-01[\s\S]*missing T-A-02/);

    assert.equal(cli("--declared", d, "--observed", clean, "--expect-revision", "tree:other").status, 1);
    assert.equal(cli("--declared", d, "--observed", clean, "--expect-revision", REV, "--require-fact", "network=loopback-only").status, 1);

    const noRevision = cli("--declared", d, "--observed", clean);
    assert.deepEqual([noRevision.status, /CHECK_STATUS did-not-run/.test(noRevision.stdout)], [2, true]);
    assert.equal(cli("--declared", d, "--observed", join(dir, "absent.json"), "--expect-revision", REV).status, 2);
    assert.equal(cli("--declared", d, "--observed", write("broken.json", "{ not json"), "--expect-revision", REV).status, 2);
    assert.equal(cli("--declared", d).status, 2);
    assert.equal(cli("--declared", d, "--observed", clean, "--expect-revision", REV, "--surprise").status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
