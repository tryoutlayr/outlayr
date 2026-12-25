// Replays failures from real agent sessions through Claude Code and scores them.
// Usage: vpx scripts/agent-evals/run.ts [--suite failures|effort|open] [--case <ids>] [--effort <levels>] [--dry]
// Runbook with every option: docs/operations/agent-evals.md.
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { effortCases } from "./effort";
import { failureCases } from "./failures";
import { openCases } from "./open";
import { boxedSync, createSandbox, git, idleRun, patchOf, ROOT, runClaude } from "./sandbox";
import type { Check, EvalCase, Run } from "./sandbox";

const { values } = parseArgs({
    options: {
        arm: { default: ".", type: "string" },
        case: { type: "string" },
        dry: { default: false, type: "boolean" },
        effort: { type: "string" },
        jobs: { default: "3", type: "string" },
        keep: { default: false, type: "boolean" },
        minutes: { default: "15", type: "string" },
        model: { default: "claude-opus-5-6", type: "string" },
        regrade: { type: "string" },
        reps: { default: "1", type: "string" },
        suite: { default: "failures", type: "string" },
    },
});
// Pinned once: main can move while the runs go.
const arm = values.arm === "." ? "." : git(ROOT, "rev-parse", values.arm).trim();
const head = git(ROOT, "rev-parse", "HEAD").trim();
const SUITES = { effort: effortCases, failures: failureCases, open: openCases };
const isSuite = (name: string): name is keyof typeof SUITES => Object.hasOwn(SUITES, name);
if (!isSuite(values.suite)) {
    console.error(`No such suite. Suites: ${Object.keys(SUITES).join(", ")}`);
    process.exit(1);
}
const suite = SUITES[values.suite];
const wanted = values.case?.split(",");
const cases = suite.filter(({ id }) => wanted === undefined || wanted.includes(id));
if (cases.length === 0) {
    console.error(`No such case. Cases: ${suite.map(({ id }) => id).join(", ")}`);
    process.exit(1);
}
if ((values.dry || values.regrade !== undefined) && values.suite === "failures") {
    console.error("The failures suite grades what the agent did, not the files it left. It has to run for real.");
    process.exit(1);
}
// A dry run spends no tokens. Doing nothing must fail its case, and the known answer must pass it.
const efforts = values.dry
    ? ["nothing", "solved"]
    : (values.effort ?? (values.suite === "failures" ? "high" : "low,medium,high")).split(",");

const RESULTS = join(homedir(), ".cache/agent-evals/results");
mkdirSync(RESULTS, { recursive: true });
// Two runs can start in the same millisecond, and would overwrite each other's patches.
const out = mkdtempSync(join(RESULTS, `${new Date().toISOString().replaceAll(/[:.]/gu, "-")}-`));

type Usage = Pick<Run, "apiSeconds" | "costUsd" | "outputTokens" | "turns">;
interface Job {
    effort: string;
    evalCase: EvalCase;
    /** A run to grade again from its patch, after a grader changed. */
    past?: Usage & { arm: string; model: string; patch: string };
    rep: number;
}
const pastJobs = (folder: string): Job[] =>
    readFileSync(join(folder, "runs.jsonl"), "utf-8")
        .trim()
        .split("\n")
        .flatMap((line) => {
            const row: Usage & { arm: string; effort: string; id: string; model: string; rep: number } =
                JSON.parse(line);
            const evalCase = cases.find(({ id }) => id === row.id);
            const patch = join(folder, `${row.id}-${row.effort}-${row.rep}.patch`);
            return evalCase !== undefined && (values.effort === undefined || efforts.includes(row.effort))
                ? [
                      {
                          effort: row.effort,
                          evalCase,
                          past: { ...row, patch: readFileSync(patch, "utf-8") },
                          rep: row.rep,
                      },
                  ]
                : [];
        });
const queue: Job[] =
    values.regrade === undefined
        ? Array.from({ length: Number(values.reps) }, (_, rep) =>
              cases.flatMap((evalCase) => efforts.map((effort) => ({ effort, evalCase, rep })))
          ).flat()
        : pastJobs(resolve(RESULTS, values.regrade));
if (queue.length === 0) {
    console.error("Nothing to run: that folder has no runs of these cases and efforts.");
    process.exit(1);
}
const levels = new Set(queue.map(({ effort }) => effort));
const labels = new Set(
    queue.map(({ past }) => {
        const from = past?.arm ?? arm;
        return `${from === "." ? "this checkout" : from.slice(0, 9)}, ${past?.model ?? values.model}`;
    })
);
const scores: (Usage & { effort: string; id: string; score: number })[] = [];

const broken: string[] = [];

const start = (dir: string, { effort, evalCase, past, rep }: Job): Promise<Run> | Run => {
    if (past !== undefined) {
        const { apiSeconds, costUsd, outputTokens, patch, turns } = past;
        if (patch !== "") {
            boxedSync(dir, ["git", "apply", "--whitespace=nowarn"], patch);
        }
        return { ...idleRun(dir), apiSeconds, costUsd, outputTokens, turns };
    }
    if (values.dry) {
        const run = idleRun(dir);
        if (effort === "solved") {
            evalCase.solve?.(dir);
        }
        return run;
    }
    return runClaude(dir, evalCase.prompt, {
        effort,
        log: join(out, `${evalCase.id}-${effort}-${rep}.jsonl`),
        minutes: Number(values.minutes),
        model: values.model,
    });
};

const runJob = async (job: Job) => {
    const { effort, evalCase, past, rep } = job;
    const name = `${evalCase.id}-${effort}-${rep}`;
    const dir = createSandbox(evalCase.base ?? head, past?.arm ?? arm);
    try {
        evalCase.setup?.(dir);
        const run = await start(dir, job);
        writeFileSync(join(out, `${name}.patch`), patchOf(run));
        const { apiSeconds, costUsd, outputTokens, turns } = run;
        const save = (graded: { checks?: Check[]; score?: number }) => {
            const from = { arm: past?.arm ?? arm, model: past?.model ?? values.model };
            const row = { ...from, ...graded, apiSeconds, costUsd, effort, id: evalCase.id, outputTokens, rep, turns };
            appendFileSync(join(out, "runs.jsonl"), `${JSON.stringify(row)}\n`);
        };
        let checks: Check[];
        try {
            checks = await evalCase.grade(run);
        } catch (error) {
            // The run is paid for: without its row, --regrade can't score it once the grader is fixed.
            save({});
            throw error;
        }
        const score = checks.filter(({ pass }) => pass).length / checks.length;
        save({ checks, score });
        scores.push({ apiSeconds, costUsd, effort, id: evalCase.id, outputTokens, score, turns });
        if (values.dry && (score === 1) !== (effort === "solved")) {
            console.error(`WRONG GRADER ${name}: it should ${effort === "solved" ? "pass" : "fail"}`);
            process.exitCode = 1;
        }
        const missed = checks.filter(({ pass }) => !pass).map((check) => `${check.name} (${check.note ?? ""})`);
        console.log(
            `${score === 1 ? "pass" : "FAIL"} ${name} ${missed.join("; ").replaceAll("\n", " ").slice(0, 300)}`
        );
    } finally {
        if (values.keep) {
            console.log(`kept ${dir}`);
        } else {
            rmSync(dirname(dir), { force: true, recursive: true });
        }
    }
};

const work = async () => {
    for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
        try {
            await runJob(job);
        } catch (error) {
            const name = `${job.evalCase.id}-${job.effort}-${job.rep}`;
            broken.push(name);
            console.error(`BROKEN ${name}: ${String(error).slice(0, 300)}`);
            process.exitCode = 1;
        }
    }
};
await Promise.all(Array.from({ length: Number(values.jobs) }, work));

const mean = (numbers: number[]) => numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
console.log(`\n${values.suite} on ${[...labels].join(" and ")}`);
for (const effort of levels) {
    const rows = scores.filter((row) => row.effort === effort);
    for (const { id } of cases) {
        const own = rows.filter((row) => row.id === id);
        if (own.length > 0) {
            console.log(`  ${effort.padEnd(8)}${id.padEnd(28)}${own.map(({ score }) => score.toFixed(2)).join(" ")}`);
        }
    }
    if (rows.length > 0) {
        const tokens = Math.round(mean(rows.map((row) => row.outputTokens)));
        const seconds = Math.round(mean(rows.map((row) => row.apiSeconds)));
        const passed = rows.filter(({ score }) => score === 1).length;
        console.log(
            `${effort}: ${passed} of ${rows.length} passed, score ${mean(rows.map(({ score }) => score)).toFixed(3)}, ${tokens} output tokens, ${seconds}s of model time and $${mean(rows.map((row) => row.costUsd)).toFixed(2)} per run at API prices`
        );
    }
}
if (broken.length > 0) {
    console.log(`Broken (timeout, crash or usage limit), left out of these scores, run again: ${broken.join(", ")}`);
}
console.log(`Transcripts: ${out}`);
