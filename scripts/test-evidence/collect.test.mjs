/**
 * The collector's own tests. Offline: `node --test "scripts/test-evidence/*.test.mjs"`.
 * The runner reports below are hand-written in the runners' own JSON shapes; every name in them is invented.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkEvidence } from "./check-results.mjs";
import { fromPlaywrightJson, fromVitestJson, gitTreeRevision, measuredFacts } from "./collect.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const scratch = (fn) => { const dir = mkdtempSync(join(tmpdir(), "collect-test-")); try { return fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); } };
const assertion = (title, status = "passed") => ({ ancestorTitles: ["a group"], fullName: `a group ${title}`, status, title, duration: 1.4, failureMessages: [], meta: {} });
const vitest = (files) => ({ numTotalTests: 0, success: true, testResults: files.map(([name, assertionResults, status = "passed"]) => ({ name, status, message: "", assertionResults })) });

test("vitest: the case ID is the leading token of the title, and a test without one is kept with id null", () => {
  const report = vitest([["/somewhere/repo/packages/services/src/__tests__/decision-cases/a.test.ts", [assertion("T-QX-01 · the title"), assertion("T-QX-02 · another · with a dot", "failed"), assertion("no id here"), assertion("T-QX-03 · skipped one", "pending")]]]);
  const [{ results }] = fromVitestJson(report, { root: "/somewhere/repo" });
  assert.deepEqual(results.map((r) => [r.id, r.title, r.status]), [["T-QX-01", "the title", "passed"], ["T-QX-02", "another · with a dot", "failed"], [null, "no id here", "passed"], ["T-QX-03", "skipped one", "pending"]]);
  assert.deepEqual([...new Set(results.map((r) => r.file))], ["packages/services/src/__tests__/decision-cases/a.test.ts"]);
});

test("vitest: only the files asked for are collected, and no absolute path survives even without a root", () => {
  const report = vitest([["/home/someone/repo/packages/services/src/__tests__/decision-cases/a.test.ts", [assertion("T-A-01 · one")]], ["/home/someone/repo/packages/services/src/__tests__/other.test.ts", [assertion("T-B-01 · two")]]]);
  const [{ results }] = fromVitestJson(report, { onlyFiles: "/decision-cases/" });
  assert.deepEqual(results.map((r) => r.id), ["T-A-01"]);
  assert.ok(!JSON.stringify(results).includes("/home/someone"));
});

test("vitest: a file that failed before any test ran is a failure, not an absence", () => {
  const report = vitest([["/r/packages/x/src/broken.test.ts", [], "failed"], ["/r/packages/x/src/empty.test.ts", [], "passed"]]);
  const [{ results }] = fromVitestJson(report, { root: "/r" });
  assert.deepEqual(results.map((r) => [r.id, r.status, r.title]), [[null, "failed", "test file did not load: packages/x/src/broken.test.ts"]]);
});

test("vitest: something that is not a vitest report is refused", () => {
  assert.throws(() => fromVitestJson({ suites: [] }), /not a vitest JSON report/);
});

const playwright = {
  config: { version: "0.0.0-handwritten", projects: [{ name: "desktop-1440", metadata: { viewport: "1440x900" } }, { name: "mobile-390", metadata: { viewport: "390x844" } }] },
  suites: [{ title: "a.spec.ts", file: "a.spec.ts", specs: [], suites: [{ title: "group", specs: [
    { title: "SAMPLE-T-01 · placeholder one", file: "a.spec.ts", tests: [
      { projectName: "desktop-1440", results: [{ retry: 0, status: "passed" }] },
      { projectName: "mobile-390", results: [{ retry: 1, status: "passed" }, { retry: 0, status: "failed" }] }] },
    { title: "SAMPLE-T-02 · placeholder two", file: "a.spec.ts", tests: [
      { projectName: "desktop-1440", results: [{ retry: 0, status: "timedOut" }, { retry: 1, status: "failed" }] },
      { projectName: "mobile-390", results: [] }] }] }] }],
};

test("playwright: one run per project, every retry kept in order, and a test with no result is skipped", () => {
  const runs = fromPlaywrightJson(playwright);
  assert.deepEqual(runs.map((r) => [r.project, r.facts]), [["desktop-1440", { project: "desktop-1440", viewport: "1440x900" }], ["mobile-390", { project: "mobile-390", viewport: "390x844" }]]);
  assert.deepEqual(runs[0].results.map((r) => [r.id, r.status, r.attempts]), [["SAMPLE-T-01", "passed", ["passed"]], ["SAMPLE-T-02", "failed", ["timedOut", "failed"]]]);
  assert.deepEqual(runs[1].results.map((r) => [r.id, r.status, r.attempts]), [["SAMPLE-T-01", "passed", ["failed", "passed"]], ["SAMPLE-T-02", "skipped", ["skipped"]]]);
  assert.throws(() => fromPlaywrightJson({ testResults: [] }), /not a Playwright JSON report/);
});

test("the revision is the tree of the content: the same whether committed or not, and different when one byte changes", () => scratch((dir) => {
  // The temporary repository answers to no machine-wide git configuration: no signing, no personal ignore file.
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
  const git = (...args) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const expected = () => { git("add", "-A"); return `tree:${git("write-tree")}`; };
  git("init", "-q");
  mkdirSync(join(dir, "ignored"));
  mkdirSync(join(dir, "sub"));
  writeFileSync(join(dir, "a.txt"), "one\n");
  writeFileSync(join(dir, ".gitignore"), "ignored/\n");
  writeFileSync(join(dir, "ignored/log.txt"), "never part of the revision\n");
  const uncommitted = gitTreeRevision(dir, env);
  assert.match(uncommitted, /^tree:[0-9a-f]{40}$/);
  assert.equal(git("status", "--porcelain").includes("?? a.txt"), true, "measuring stages nothing in the checkout's own index");
  assert.equal(uncommitted, expected());
  git("commit", "-q", "-m", "c");
  assert.equal(gitTreeRevision(dir, env), uncommitted);
  assert.equal(gitTreeRevision(dir, env), `tree:${git("rev-parse", "HEAD^{tree}")}`);

  writeFileSync(join(dir, "a.txt"), "two\n");
  const changed = gitTreeRevision(dir, env);
  assert.notEqual(changed, uncommitted);
  assert.equal(gitTreeRevision(join(dir, "sub"), env), changed, "the same revision from any directory of the checkout");
  writeFileSync(join(dir, "ignored/log.txt"), "an ignored file changes nothing\n");
  assert.equal(gitTreeRevision(dir, env), changed);

  // A tracked file stays in the revision even when an ignore rule names it.
  writeFileSync(join(dir, "ignored/kept.txt"), "tracked on purpose\n");
  git("add", "-f", "ignored/kept.txt");
  git("add", "-A");
  git("commit", "-q", "-m", "c2");
  writeFileSync(join(dir, "b.txt"), "new and not committed\n");
  const withKept = gitTreeRevision(dir, env);
  assert.equal(withKept, expected());
  assert.match(git("ls-tree", "-r", "--name-only", withKept.slice(5)), /ignored\/kept\.txt/);
}));

test("measured facts are measured: the Node major, the platform, and what the network looked like", () => {
  const facts = measuredFacts();
  assert.equal(facts.nodeMajor, Number(process.versions.node.split(".")[0]));
  assert.equal(facts.platform, process.platform);
  assert.ok(["loopback-only", "host-network", "unknown"].includes(facts.network));
});

test("the command line: vitest report in, observed file out, checked against a declared list; no report or no revision is exit 2", () => scratch((dir) => {
  const cli = (...args) => spawnSync(process.execPath, [join(here, "collect.mjs"), ...args], { encoding: "utf8" });
  const input = join(dir, "vitest.json");
  writeFileSync(input, JSON.stringify(vitest([[`${dir}/pkg/src/a.test.ts`, [assertion("T-A-01 · one"), assertion("T-A-02 · two")]]])));
  const out = join(dir, "observed.json");
  const base = ["--from", "vitest-json", "--input", input, "--suite", "unit", "--evidence-kind", "actual", "--environment-key", "node", "--run", "r1", "--out", out];

  const ok = cli(...base, "--revision", "tree:abc", "--root", dir, "--fact", "lane=unit");
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /^COLLECT_STATUS wrote runs=1 results=2 revision=tree:abc /);
  const observed = JSON.parse(readFileSync(out, "utf8"));
  assert.deepEqual(observed.runs[0].results.map((r) => [r.id, r.file]), [["T-A-01", "pkg/src/a.test.ts"], ["T-A-02", "pkg/src/a.test.ts"]]);
  assert.equal(observed.runs[0].environment.facts.lane, "unit");
  assert.ok(!readFileSync(out, "utf8").includes(dir), "no absolute path in the observed file");
  const declared = { schema: "test-evidence/declared/v1", suite: "unit", evidenceKind: "actual", environments: [{ key: "node" }], cases: [{ id: "T-A-01", title: "one" }, { id: "T-A-02", title: "two" }] };
  assert.equal(checkEvidence(declared, observed, { expectRevision: "tree:abc" }).verdict, "COMPLETE");

  // A second run appended as a declared retry of the first.
  const retried = cli(...base.slice(0, -4), "--run", "r2", "--retry-of", "r1", "--append", out, "--out", out, "--revision", "tree:abc", "--root", dir);
  assert.equal(retried.status, 0, retried.stderr);
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).runs.map((r) => [r.run, r.retryOf ?? null]), [["r1", null], ["r2", "r1"]]);

  assert.equal(cli(...base).status, 2, "no revision");
  assert.equal(cli(...base.map((a) => (a === input ? join(dir, "absent.json") : a)), "--revision", "tree:abc").status, 2, "no report");
  assert.equal(cli(...base.map((a) => (a === "actual" ? "sample" : a)), "--revision", "tree:abc").status, 2, "sample without a notice");
  assert.equal(cli(...base.map((a) => (a === "unit" ? "other" : a)), "--revision", "tree:abc", "--append", out).status, 2, "append to another suite");
}));

test("the command line: a Playwright report becomes one run per project, labelled sample only with a notice", () => scratch((dir) => {
  const input = join(dir, "pw.json");
  writeFileSync(input, JSON.stringify(playwright));
  const out = join(dir, "observed.json");
  const r = spawnSync(process.execPath, [join(here, "collect.mjs"), "--from", "playwright-json", "--input", input, "--suite", "SAMPLE-unit", "--evidence-kind", "sample", "--notice", "SAMPLE. Invented.", "--run", "pw", "--revision", "sample:x", "--out", out], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const observed = JSON.parse(readFileSync(out, "utf8"));
  assert.deepEqual([observed.evidenceKind, observed.notice], ["sample", "SAMPLE. Invented."]);
  assert.deepEqual(observed.runs.map((x) => [x.run, x.environment.key, x.environment.facts.viewport]), [["pw-desktop-1440", "desktop-1440", "1440x900"], ["pw-mobile-390", "mobile-390", "390x844"]]);
}));
