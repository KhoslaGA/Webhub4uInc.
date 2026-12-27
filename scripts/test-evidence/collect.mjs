#!/usr/bin/env node
/**
 * Turns a runner's own JSON report into the observed-results file that
 * check-results.mjs reads. Offline; no dependency beyond Node (and `git`
 * only when asked to measure the revision).
 *
 *   node scripts/test-evidence/collect.mjs --from vitest-json --input <vitest.json> \
 *     --suite <name> --evidence-kind actual|sample [--notice <text>] \
 *     --environment-key <key> --run <id> [--retry-of <run>] \
 *     (--revision <text> | --revision-from-git <dir>) \
 *     [--only-files <substring>] [--id-pattern <regex>] [--fact key=value]... \
 *     [--append <observed.json>] --out <observed.json>
 *
 *   node scripts/test-evidence/collect.mjs --from playwright-json --input <report.json> ...
 *     One run per Playwright project; the project name is the environment key.
 *
 *   node scripts/test-evidence/collect.mjs --print-revision <dir>
 *
 * What it records is what it measured where it ran: the Node major version,
 * the platform, and whether the machine had any network interface other than
 * loopback. Run it in the same place as the tests, straight after them. It
 * copies no environment variable and no absolute path: file names are kept
 * relative to the report's root.
 *
 * The revision is the git TREE of the checkout, written `tree:<sha>`: the
 * exact content that was tested, committed or not. A clean checkout gives the
 * tree of HEAD; otherwise the tree is computed on a throwaway index, so the
 * checkout's own index is not touched. Reports and logs must be written
 * outside the checkout (or to an ignored path), or they become part of it.
 *
 * A test's case ID is the leading token of its title, by default
 * `DC-QX-01 · title`. A test in scope with no ID is kept, with `id: null`, so
 * the checker can name it; it is never dropped.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { OBSERVED_SCHEMA, parseFact } from "./check-results.mjs";

export const DEFAULT_ID_PATTERN = "^([A-Z][A-Z0-9]*(?:-[A-Z0-9]+)+) · (.+)$";

/**
 * `tree:<sha>` of the checkout's content as git sees it: tracked files as they are on disk now, plus untracked files
 * that are not ignored. A clean checkout gives the tree of HEAD; otherwise the tree is computed on a throwaway index
 * seeded from HEAD, so the checkout's own index is not touched and a tracked file stays in even if an ignore rule names it.
 */
export function gitTreeRevision(dir, baseEnv = process.env) {
  const run = (cwd, args, env = {}) => execFileSync("git", args, { cwd, env: { ...baseEnv, ...env }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const top = run(dir, ["rev-parse", "--show-toplevel"]);
  const git = (args, env) => run(top, args, env);
  let hasHead = true;
  try { git(["rev-parse", "--verify", "--quiet", "HEAD"]); } catch { hasHead = false; }
  if (hasHead && git(["status", "--porcelain"]) === "") return `tree:${git(["rev-parse", "HEAD^{tree}"])}`;
  const scratch = mkdtempSync(join(tmpdir(), "test-evidence-index-"));
  try {
    const env = { GIT_INDEX_FILE: join(scratch, "index") };
    if (hasHead) git(["read-tree", "HEAD"], env);
    git(["add", "-A", "."], env);
    return `tree:${git(["write-tree"], env)}`;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Facts measured here and now. Nothing is assumed: an interface list that cannot be read is reported as unknown. */
export function measuredFacts() {
  let network = "unknown";
  try {
    const all = Object.values(networkInterfaces()).flat().filter(Boolean);
    network = all.length > 0 && all.every((i) => i.internal) ? "loopback-only" : all.length > 0 ? "host-network" : "unknown";
  } catch { /* stays unknown */ }
  return { nodeMajor: Number(process.versions.node.split(".")[0]), platform: process.platform, network };
}

const identify = (title, pattern) => {
  const m = new RegExp(pattern, "u").exec(title);
  return m ? { id: m[1], title: m[2] ?? title } : { id: null, title };
};

/** vitest `--reporter=json`: one result per test, in file order. */
export function fromVitestJson(report, { onlyFiles, idPattern = DEFAULT_ID_PATTERN, root } = {}) {
  if (!report || !Array.isArray(report.testResults)) throw new Error("not a vitest JSON report: testResults is missing");
  const results = [];
  for (const file of report.testResults) {
    const name = String(file.name ?? "");
    if (onlyFiles && !name.includes(onlyFiles)) continue;
    const shown = root && name.startsWith(root) ? relative(root, name) : name.replace(/^.*\/(packages|apps)\//, "$1/");
    // A file that failed before any test ran reports no assertion: it is a failure, not an absence.
    if (!Array.isArray(file.assertionResults) || file.assertionResults.length === 0) {
      if (file.status === "failed") results.push({ id: null, title: `test file did not load: ${shown}`, status: "failed", file: shown });
      continue;
    }
    for (const a of file.assertionResults) {
      const { id, title } = identify(String(a.title ?? ""), idPattern);
      results.push({ id, title, status: String(a.status ?? "unknown"), file: shown, durationMs: typeof a.duration === "number" ? Math.round(a.duration) : null });
    }
  }
  return [{ results }];
}

/** Playwright `--reporter=json`: one run per project, every retry kept as an attempt. */
export function fromPlaywrightJson(report, { idPattern = DEFAULT_ID_PATTERN } = {}) {
  if (!report || !Array.isArray(report.suites)) throw new Error("not a Playwright JSON report: suites is missing");
  const byProject = new Map();
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      const { id, title } = identify(String(spec.title ?? ""), idPattern);
      for (const t of spec.tests ?? []) {
        const project = String(t.projectName ?? "default");
        if (!byProject.has(project)) byProject.set(project, []);
        const attempts = (t.results ?? []).slice().sort((a, b) => (a.retry ?? 0) - (b.retry ?? 0)).map((r) => String(r.status ?? "unknown"));
        // A test with no result was not executed (skipped before it started).
        const status = attempts.length ? attempts[attempts.length - 1] : "skipped";
        byProject.get(project).push({ id, title, status, attempts: attempts.length ? attempts : ["skipped"], file: String(spec.file ?? suite.file ?? "") });
      }
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const s of report.suites) walk(s);
  const metadata = new Map((report.config?.projects ?? []).map((p) => [String(p.name), p.metadata && typeof p.metadata === "object" ? p.metadata : {}]));
  return [...byProject].map(([project, results]) => ({ project, facts: { project, ...(metadata.get(project) ?? {}) }, results }));
}

function parseArgs(argv) {
  const out = { facts: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => { const v = argv[++i]; if (v === undefined) throw new Error(`${a} needs a value`); return v; };
    const names = { "--from": "from", "--input": "input", "--suite": "suite", "--evidence-kind": "evidenceKind", "--notice": "notice", "--environment-key": "environmentKey", "--run": "run", "--retry-of": "retryOf", "--revision": "revision", "--revision-from-git": "revisionFromGit", "--only-files": "onlyFiles", "--id-pattern": "idPattern", "--append": "append", "--out": "out", "--print-revision": "printRevision", "--root": "root" };
    if (a === "--fact") { const [k, ...rest] = value().split("="); if (!k || rest.length === 0) throw new Error("--fact takes key=value"); out.facts[k] = parseFact(rest.join("=")); }
    else if (names[a]) out[names[a]] = value();
    else throw new Error(`unknown argument ${a}`);
  }
  return out;
}

export function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
    if (args.printRevision) { process.stdout.write(`${gitTreeRevision(args.printRevision)}\n`); return 0; }
    for (const k of ["from", "input", "suite", "evidenceKind", "run", "out"]) if (!args[k]) throw new Error(`--${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)} is required`);
    if (!args.revision && !args.revisionFromGit) throw new Error("--revision or --revision-from-git is required: evidence without a revision is evidence for nothing");
    if (args.evidenceKind !== "actual" && args.evidenceKind !== "sample") throw new Error('--evidence-kind must be "actual" or "sample"');
    if (args.evidenceKind === "sample" && !args.notice) throw new Error("sample evidence needs --notice");
    if (!existsSync(args.input)) throw new Error(`${args.input} does not exist: the runner wrote no report`);
    const report = JSON.parse(readFileSync(args.input, "utf8"));
    const revision = args.revision ?? gitTreeRevision(args.revisionFromGit);
    const measured = measuredFacts();
    const options = { onlyFiles: args.onlyFiles, ...(args.idPattern ? { idPattern: args.idPattern } : {}), root: args.root ?? (args.revisionFromGit ? realpathSync(args.revisionFromGit) : undefined) };
    let runs;
    if (args.from === "vitest-json") {
      if (!args.environmentKey) throw new Error("--environment-key is required for vitest-json");
      runs = fromVitestJson(report, options).map((r) => ({ run: args.run, ...(args.retryOf ? { retryOf: args.retryOf } : {}), revision, environment: { key: args.environmentKey, facts: { ...measured, ...args.facts } }, tool: "vitest-json", results: r.results }));
    } else if (args.from === "playwright-json") {
      runs = fromPlaywrightJson(report, options).map((r) => ({ run: `${args.run}-${r.project}`, ...(args.retryOf ? { retryOf: `${args.retryOf}-${r.project}` } : {}), revision, environment: { key: r.project, facts: { ...measured, ...r.facts, ...args.facts } }, tool: `playwright-json${report.config?.version ? ` ${report.config.version}` : ""}`, results: r.results }));
    } else throw new Error('--from must be "vitest-json" or "playwright-json"');
    const earlier = args.append && existsSync(args.append) ? JSON.parse(readFileSync(args.append, "utf8")) : null;
    if (earlier && (earlier.suite !== args.suite || earlier.evidenceKind !== args.evidenceKind)) throw new Error("--append: the earlier file is for another suite or another kind of evidence");
    const observed = { schema: OBSERVED_SCHEMA, suite: args.suite, evidenceKind: args.evidenceKind, ...(args.notice ? { notice: args.notice } : {}), runs: [...(earlier?.runs ?? []), ...runs] };
    writeFileSync(args.out, `${JSON.stringify(observed, null, 2)}\n`);
    const n = runs.reduce((sum, r) => sum + r.results.length, 0);
    process.stdout.write(`COLLECT_STATUS wrote runs=${runs.length} results=${n} revision=${revision} network=${measured.network} node=${measured.nodeMajor}\n`);
    return 0;
  } catch (e) {
    process.stderr.write(`collect: ${e instanceof Error ? e.message : String(e)}\n`);
    return 2;
  }
}

const invoked = process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) process.exitCode = main(process.argv.slice(2));
