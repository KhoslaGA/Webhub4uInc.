#!/usr/bin/env node
/**
 * Test-result checker. Offline: reads two JSON files and the clock is never
 * consulted. No dependency beyond Node.
 *
 * It answers one question: is the evidence that came back the evidence that
 * was asked for? A list of case IDs is DECLARED before the run; what the run
 * OBSERVED is compared with it, case by case and environment by environment,
 * on the revision that was meant to be tested. Totals are never the test:
 * 60 declared and 60 observed can still hide a case that never ran and
 * another that ran twice.
 *
 *   node scripts/test-evidence/check-results.mjs \
 *     --declared <declared.json> --observed <observed.json> \
 *     --expect-revision <revision> [--require-fact key=value]... \
 *     [--report <report.json>] [--text <report.txt>]
 *
 * What it catches, each by name:
 *   missing            a declared case with no result in a declared environment
 *   duplicate          two results for one case in one environment that are not a declared retry
 *   unexpected         a result for a case (or a case/environment pair) that was never declared
 *   unidentified       a result that carries no case ID
 *   wrong_revision     a run made on a revision other than the expected one
 *   wrong_environment  a run whose measured facts are not the declared ones
 *   failed, skipped    a declared case whose last attempt did not pass
 *   passed_on_retry    a case that passed only after an attempt that did not
 *   title_mismatch     an ID that now names a different test
 *   plus the labels: suite_mismatch, evidence_kind_mismatch, declared_duplicate,
 *   unexpected_environment, invalid_retry_link, unknown_status
 *
 * Exit codes are three-valued on purpose:
 *   0  the evidence is complete (COMPLETE, or SAMPLE_CONSISTENT for sample evidence)
 *   1  the check ran and found something (INCOMPLETE / SAMPLE_INCONSISTENT)
 *   2  the check DID NOT RUN: a file is missing or unusable, there is no
 *      expected revision, or nothing at all was observed. Never a pass.
 *
 * SAMPLE evidence is a demonstration of this checker. It is never coverage of
 * a site or a service: its case IDs must start with SAMPLE-, it must carry a
 * notice, its best verdict is SAMPLE_CONSISTENT, and every rendering says so.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { realpathSync } from "node:fs";

export const DECLARED_SCHEMA = "test-evidence/declared/v1";
export const OBSERVED_SCHEMA = "test-evidence/observed/v1";
export const REPORT_SCHEMA = "test-evidence/report/v1";
export const SAMPLE_PREFIX = "SAMPLE-";

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v) => typeof v === "string" && v.trim().length > 0;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Every status a runner reports, as one of four. Anything unrecognized stays unknown and never counts as a pass. */
export function normalizeStatus(raw) {
  const s = String(raw ?? "").toLowerCase();
  if (["passed", "pass", "ok", "expected"].includes(s)) return "passed";
  if (["failed", "fail", "timedout", "timed_out", "interrupted", "unexpected", "error"].includes(s)) return "failed";
  if (["skipped", "skip", "pending", "todo", "disabled", "fixme"].includes(s)) return "skipped";
  return "unknown";
}

/** Structural problems that make a file unusable. An unusable file is exit 2, never a finding. */
export function validateDeclared(d) {
  const p = [];
  if (!isObject(d)) return ["declared: not a JSON object"];
  if (d.schema !== DECLARED_SCHEMA) p.push(`declared: schema must be ${DECLARED_SCHEMA}`);
  if (!isText(d.suite)) p.push("declared: suite is required");
  if (d.evidenceKind !== "actual" && d.evidenceKind !== "sample") p.push('declared: evidenceKind must be "actual" or "sample"');
  if (d.evidenceKind === "sample" && !isText(d.notice)) p.push("declared: sample evidence must carry a notice");
  if (!Array.isArray(d.environments) || d.environments.length === 0) p.push("declared: at least one environment is required");
  else {
    const keys = new Set();
    for (const e of d.environments) {
      if (!isObject(e) || !isText(e.key)) p.push("declared: every environment needs a key");
      else if (keys.has(e.key)) p.push(`declared: environment ${e.key} is listed twice`);
      else keys.add(e.key);
      if (isObject(e) && e.facts !== undefined && !isObject(e.facts)) p.push(`declared: environment ${e.key}: facts must be an object`);
    }
  }
  if (!Array.isArray(d.cases) || d.cases.length === 0) p.push("declared: at least one case is required");
  else
    for (const c of d.cases) {
      if (!isObject(c) || !isText(c.id)) { p.push("declared: every case needs an id"); continue; }
      if (c.environments !== undefined && (!Array.isArray(c.environments) || c.environments.length === 0 || !c.environments.every(isText))) p.push(`declared: case ${c.id}: environments must be a non-empty list of keys`);
      if (d.evidenceKind === "sample" && !c.id.startsWith(SAMPLE_PREFIX)) p.push(`declared: sample case ${c.id} must start with ${SAMPLE_PREFIX}`);
      if (d.evidenceKind === "actual" && c.id.startsWith(SAMPLE_PREFIX)) p.push(`declared: ${c.id} is a sample ID in evidence declared as actual`);
    }
  if (d.policy !== undefined && (!isObject(d.policy) || (d.policy.passOnRetry !== undefined && !["finding", "report"].includes(d.policy.passOnRetry)))) p.push('declared: policy.passOnRetry must be "finding" or "report"');
  return p;
}

export function validateObserved(o) {
  const p = [];
  if (!isObject(o)) return ["observed: not a JSON object"];
  if (o.schema !== OBSERVED_SCHEMA) p.push(`observed: schema must be ${OBSERVED_SCHEMA}`);
  if (!isText(o.suite)) p.push("observed: suite is required");
  if (o.evidenceKind !== "actual" && o.evidenceKind !== "sample") p.push('observed: evidenceKind must be "actual" or "sample"');
  if (o.evidenceKind === "sample" && !isText(o.notice)) p.push("observed: sample evidence must carry a notice");
  if (!Array.isArray(o.runs)) return [...p, "observed: runs must be a list"];
  const seen = new Set();
  for (const r of o.runs) {
    if (!isObject(r) || !isText(r.run)) { p.push("observed: every run needs a run id"); continue; }
    if (seen.has(r.run)) p.push(`observed: run ${r.run} is listed twice`);
    seen.add(r.run);
    if (!isText(r.revision)) p.push(`observed: run ${r.run}: revision is required`);
    if (!isObject(r.environment) || !isText(r.environment.key) || !isObject(r.environment.facts ?? {})) p.push(`observed: run ${r.run}: environment needs a key and facts`);
    if (r.retryOf !== undefined && !isText(r.retryOf)) p.push(`observed: run ${r.run}: retryOf must name a run`);
    if (!Array.isArray(r.results)) { p.push(`observed: run ${r.run}: results must be a list`); continue; }
    for (const x of r.results) {
      if (!isObject(x)) { p.push(`observed: run ${r.run}: a result is not an object`); continue; }
      if (x.id !== null && !isText(x.id)) p.push(`observed: run ${r.run}: a result's id must be text or null`);
      if (!isText(x.status)) p.push(`observed: run ${r.run}: result ${x.id ?? "(no id)"} has no status`);
      if (x.attempts !== undefined && (!Array.isArray(x.attempts) || x.attempts.length === 0 || !x.attempts.every(isText))) p.push(`observed: run ${r.run}: result ${x.id ?? "(no id)"}: attempts must be a non-empty list of statuses`);
    }
  }
  return p;
}

const didNotRun = (reason, problems, base = {}) => ({
  schema: REPORT_SCHEMA,
  verdict: "DID_NOT_RUN",
  exitCode: 2,
  reason,
  problems,
  suite: base.suite ?? null,
  evidenceKind: base.evidenceKind ?? null,
  coverageClaim: "none: the check did not run, so nothing is shown either way",
  expectedRevision: base.expectedRevision ?? null,
  observedRevisions: [],
  totals: null,
  findings: [],
  cases: [],
});

/**
 * Compare. `options.expectRevision` is the revision the evidence is meant to
 * be for; it comes from outside the tested tree (a tree cannot name its own
 * hash). `options.requireFacts` adds facts every run must have measured.
 */
export function checkEvidence(declared, observed, options = {}) {
  const problems = [...validateDeclared(declared), ...validateObserved(observed)];
  const expectedRevision = options.expectRevision ?? (isObject(declared) && isText(declared.revision) ? declared.revision : null);
  const base = { suite: isObject(declared) ? declared.suite : null, evidenceKind: isObject(declared) ? declared.evidenceKind : null, expectedRevision };
  if (problems.length) return didNotRun("an input file is unusable", problems, base);
  if (!isText(expectedRevision)) return didNotRun("no expected revision was given: the check cannot say which code the evidence is for", [], base);
  const observedResults = observed.runs.reduce((n, r) => n + r.results.length, 0);
  if (observed.runs.length === 0 || observedResults === 0) return didNotRun("nothing was observed: no run, or runs with no result. Looking at nothing is not a pass.", [], base);

  const findings = [];
  const add = (cls, detail, at = {}) => findings.push({ class: cls, ...at, detail });
  const sample = declared.evidenceKind === "sample";
  const requireFacts = options.requireFacts ?? {};

  if (declared.suite !== observed.suite) add("suite_mismatch", `declared suite ${declared.suite}, observed suite ${observed.suite}`);
  if (declared.evidenceKind !== observed.evidenceKind) add("evidence_kind_mismatch", `declared as ${declared.evidenceKind}, observed as ${observed.evidenceKind}: sample evidence is never actual evidence`);

  // The declared list itself.
  const environments = new Map(declared.environments.map((e) => [e.key, e.facts ?? {}]));
  const required = new Map(); // "id@@environment" -> { id, environment, title }
  const declaredIds = new Set();
  for (const c of declared.cases) {
    if (declaredIds.has(c.id)) { add("declared_duplicate", "the declared list names this case twice", { id: c.id }); continue; }
    declaredIds.add(c.id);
    for (const key of c.environments ?? [...environments.keys()]) {
      if (!environments.has(key)) { add("unexpected_environment", `the declared case names environment ${key}, which is not declared`, { id: c.id, environment: key }); continue; }
      required.set(`${c.id}@@${key}`, { id: c.id, environment: key, title: c.title ?? null });
    }
  }

  // The runs: revision, environment facts, retry links.
  const order = new Map(observed.runs.map((r, i) => [r.run, i]));
  const runs = new Map();
  for (const r of observed.runs) {
    const state = { run: r.run, revision: r.revision, environment: r.environment.key, wrongRevision: false, wrongEnvironment: false, unknownEnvironment: false, retryOf: null };
    if (r.revision !== expectedRevision) { state.wrongRevision = true; add("wrong_revision", `run made on ${r.revision}, expected ${expectedRevision}; its ${r.results.length} result(s) are not evidence for the expected revision`, { run: r.run, environment: r.environment.key }); }
    const wanted = environments.get(r.environment.key);
    if (!wanted) { state.unknownEnvironment = true; add("unexpected_environment", `run made in environment ${r.environment.key}, which is not declared`, { run: r.run, environment: r.environment.key }); }
    else
      for (const [k, v] of Object.entries({ ...wanted, ...requireFacts })) {
        const got = (r.environment.facts ?? {})[k];
        if (!same(got, v)) { state.wrongEnvironment = true; add("wrong_environment", `fact ${k}: expected ${JSON.stringify(v)}, measured ${got === undefined ? "nothing" : JSON.stringify(got)}`, { run: r.run, environment: r.environment.key }); }
      }
    if (r.retryOf !== undefined) {
      const earlier = runs.get(r.retryOf);
      if (!earlier) add("invalid_retry_link", `retryOf names ${r.retryOf}, which is not an earlier run`, { run: r.run });
      else if (earlier.environment !== r.environment.key) add("invalid_retry_link", `a retry of ${r.retryOf} must run in the same environment (${earlier.environment}), not ${r.environment.key}`, { run: r.run });
      else state.retryOf = r.retryOf;
    }
    runs.set(r.run, state);
  }
  const retries = (later, earlier) => { for (let at = runs.get(later)?.retryOf ?? null; at; at = runs.get(at)?.retryOf ?? null) if (at === earlier) return true; return false; };

  // Every observed result goes to the declared pair it answers, or is named as outside the list.
  const buckets = new Map();
  for (const r of observed.runs)
    for (const x of r.results) {
      const at = { run: r.run, environment: r.environment.key };
      if (x.id === null) { add("unidentified", `a result carries no case ID${x.title ? `: ${x.title}` : ""}`, at); continue; }
      const key = `${x.id}@@${r.environment.key}`;
      if (!required.has(key)) { add("unexpected", declaredIds.has(x.id) ? "the case is declared, but not for this environment" : "the case is not in the declared list", { id: x.id, ...at }); continue; }
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push({ run: r.run, title: x.title ?? null, attempts: (x.attempts ?? [x.status]).map(normalizeStatus), raw: x.attempts ?? [x.status] });
    }

  // Each declared pair, by identity.
  const cases = [];
  for (const [key, want] of required) {
    const all = buckets.get(key) ?? [];
    const at = { id: want.id, environment: want.environment };
    const usable = all.filter((x) => { const s = runs.get(x.run); return !s.wrongRevision && !s.wrongEnvironment; });
    let status;
    let attempts = [];
    if (all.length === 0) { status = "missing"; add("missing", "declared, and no result came back", at); }
    else if (usable.length === 0) status = all.some((x) => runs.get(x.run).wrongRevision) ? "wrong_revision" : "wrong_environment";
    else {
      const sorted = [...usable].sort((a, b) => order.get(a.run) - order.get(b.run));
      const inRuns = [...new Set(sorted.map((x) => x.run))];
      let duplicate = null;
      for (const run of inRuns) { const n = sorted.filter((x) => x.run === run).length; if (n > 1) duplicate = `${n} results in run ${run}`; }
      for (let i = 1; i < inRuns.length && !duplicate; i++) if (!retries(inRuns[i], inRuns[i - 1])) duplicate = `results in runs ${inRuns[i - 1]} and ${inRuns[i]}, and ${inRuns[i]} is not declared as a retry of ${inRuns[i - 1]}`;
      attempts = sorted.flatMap((x) => x.attempts);
      const last = attempts[attempts.length - 1];
      if (duplicate) { status = "duplicate"; add("duplicate", duplicate, at); }
      else if (attempts.includes("unknown")) { status = "unknown_status"; add("unknown_status", `a status the checker does not know: ${sorted.flatMap((x) => x.raw).join(", ")}`, at); }
      else if (last === "failed") { status = "failed"; add("failed", `last attempt failed (${attempts.join(" → ")})`, at); }
      else if (last === "skipped") { status = "skipped"; add("skipped", `last attempt was skipped (${attempts.join(" → ")}); a skipped case is not evidence`, at); }
      else if (attempts.some((a) => a !== "passed")) { status = "passed_on_retry"; add("passed_on_retry", `passed only after an attempt that did not (${attempts.join(" → ")})`, at); }
      else status = "passed";
      const other = want.title !== null ? sorted.find((x) => x.title !== null && x.title !== want.title) : undefined;
      if (other) add("title_mismatch", `declared as "${want.title}", observed as "${other.title}"`, at);
    }
    cases.push({ id: want.id, environment: want.environment, status, attempts, runs: [...new Set(all.map((x) => x.run))] });
  }

  const count = (status) => cases.filter((c) => c.status === status).length;
  const by = (cls) => findings.filter((f) => f.class === cls).length;
  const blocking = findings.filter((f) => !(f.class === "passed_on_retry" && declared.policy?.passOnRetry === "report"));
  const clean = blocking.length === 0;
  return {
    schema: REPORT_SCHEMA,
    verdict: sample ? (clean ? "SAMPLE_CONSISTENT" : "SAMPLE_INCONSISTENT") : clean ? "COMPLETE" : "INCOMPLETE",
    exitCode: clean ? 0 : 1,
    suite: declared.suite,
    evidenceKind: declared.evidenceKind,
    notice: sample ? declared.notice : null,
    coverageClaim: sample
      ? "none: SAMPLE evidence demonstrates the checker and is not coverage of any site or service"
      : `the ${declaredIds.size} declared case(s) in ${environments.size} environment(s) on ${expectedRevision}, and nothing else`,
    expectedRevision,
    observedRevisions: [...new Set(observed.runs.map((r) => r.revision))],
    requiredFacts: requireFacts,
    totals: {
      declaredCases: declaredIds.size,
      environments: environments.size,
      requiredResults: required.size,
      observedRuns: observed.runs.length,
      observedResults,
      passed: count("passed"),
      passedOnRetry: count("passed_on_retry"),
      failed: count("failed"),
      skipped: count("skipped"),
      missing: count("missing"),
      duplicate: count("duplicate"),
      wrongRevision: count("wrong_revision"),
      wrongEnvironment: count("wrong_environment"),
      unknownStatus: count("unknown_status"),
      unexpected: by("unexpected"),
      unidentified: by("unidentified"),
      findings: findings.length,
      blockingFindings: blocking.length,
    },
    findings,
    cases,
  };
}

/** The report for a person. Sample evidence is labelled on the first line and the last. */
export function renderText(report) {
  const lines = [];
  const sample = report.evidenceKind === "sample";
  if (sample) lines.push("SAMPLE EVIDENCE. A demonstration of the checker. NOT coverage of any site or service.");
  lines.push(`CHECK_STATUS ${report.verdict === "DID_NOT_RUN" ? "did-not-run" : "ran"} suite=${report.suite ?? "?"} kind=${report.evidenceKind ?? "?"} expected=${report.expectedRevision ?? "none"} verdict=${report.verdict}`);
  if (report.verdict === "DID_NOT_RUN") {
    lines.push(`Did not run: ${report.reason}`);
    for (const p of report.problems) lines.push(`  - ${p}`);
    return `${lines.join("\n")}\n`;
  }
  const t = report.totals;
  lines.push(`Declared: ${t.declaredCases} case(s) x ${t.environments} environment(s) = ${t.requiredResults} required result(s)`);
  lines.push(`Observed: ${t.observedResults} result(s) in ${t.observedRuns} run(s), revision(s) ${report.observedRevisions.join(", ")}`);
  lines.push(`By case: passed ${t.passed}, passed on retry ${t.passedOnRetry}, failed ${t.failed}, skipped ${t.skipped}, missing ${t.missing}, duplicate ${t.duplicate}, wrong revision ${t.wrongRevision}, wrong environment ${t.wrongEnvironment}, unknown status ${t.unknownStatus}`);
  lines.push(`Outside the list: unexpected ${t.unexpected}, unidentified ${t.unidentified}`);
  if (t.requiredResults === t.observedResults && t.blockingFindings > 0) lines.push("Note: the totals match and the evidence does not. Counts alone would have passed this.");
  lines.push(report.findings.length ? `Findings (${report.findings.length}, ${t.blockingFindings} blocking):` : "Findings: none");
  for (const f of report.findings) lines.push(`  - ${f.class}${f.id ? ` ${f.id}` : ""}${f.environment ? ` [${f.environment}]` : ""}${f.run ? ` (run ${f.run})` : ""}: ${f.detail}`);
  lines.push(`Covers: ${report.coverageClaim}`);
  if (sample) lines.push(`Notice: ${report.notice}`);
  return `${lines.join("\n")}\n`;
}

function parseArgs(argv) {
  const out = { requireFacts: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined) throw new Error(`${a} needs a value`); return v; };
    if (a === "--declared") out.declared = value();
    else if (a === "--observed") out.observed = value();
    else if (a === "--expect-revision") out.expectRevision = value();
    else if (a === "--report") out.report = value();
    else if (a === "--text") out.text = value();
    else if (a === "--require-fact") { const [k, ...rest] = value().split("="); if (!k || rest.length === 0) throw new Error("--require-fact takes key=value"); out.requireFacts[k] = parseFact(rest.join("=")); }
    else throw new Error(`unknown argument ${a}`);
  }
  if (!out.declared || !out.observed) throw new Error("--declared and --observed are required");
  return out;
}
/** key=22 is the number 22, key=true the boolean; anything else is text. */
export const parseFact = (v) => (/^-?\d+$/.test(v) ? Number(v) : v === "true" ? true : v === "false" ? false : v);

const readJson = (path) => {
  try { return { value: JSON.parse(readFileSync(path, "utf8")) }; }
  catch (e) { return { problem: `${path}: ${e instanceof Error ? e.message.split("\n")[0] : "unreadable"}` }; }
};

export function main(argv) {
  let args;
  try { args = parseArgs(argv); }
  catch (e) { process.stderr.write(`check-results: ${e.message}\n`); return 2; }
  const d = readJson(args.declared);
  const o = readJson(args.observed);
  const unread = [d.problem, o.problem].filter(Boolean);
  const report = unread.length
    ? didNotRun("a file could not be read", unread, { expectedRevision: args.expectRevision ?? null })
    : checkEvidence(d.value, o.value, { ...(args.expectRevision ? { expectRevision: args.expectRevision } : {}), requireFacts: args.requireFacts });
  const text = renderText(report);
  if (args.report) writeFileSync(args.report, `${JSON.stringify(report, null, 2)}\n`);
  if (args.text) writeFileSync(args.text, text);
  process.stdout.write(text);
  return report.exitCode;
}

const invoked = process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) process.exitCode = main(process.argv.slice(2));
