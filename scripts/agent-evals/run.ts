// Replays failures from real agent sessions through Claude Code and scores them.
// Usage: vpx scripts/agent-evals/run.ts [--suite failures|effort] [--case <ids>] [--arm <git ref>] [--effort <levels>]
// Runbook with every option: docs/operations/agent-evals.md.
import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

import { effortCases } from "./effort";
import { failureCases } from "./failures";
import { createSandbox, git, ROOT, runClaude } from "./sandbox";
import type { EvalCase } from "./sandbox";

const { values } = parseArgs({
    options: {
        arm: { default: ".", type: "string" },
        case: { type: "string" },
        effort: { type: "string" },
        jobs: { default: "3", type: "string" },
        keep: { default: false, type: "boolean" },
        minutes: { default: "15", type: "string" },
        model: { default: "claude-opus-5-6", type: "string" },
        reps: { default: "1", type: "string" },
        suite: { default: "failures", type: "string" },
    },
});
// Pinned once: main can move while the runs go.
const arm = values.arm === "." ? "." : git(ROOT, "rev-parse", values.arm).trim();
const head = git(ROOT, "rev-parse", "HEAD").trim();
const suite = values.suite === "effort" ? effortCases : failureCases;
const wanted = values.case?.split(",");
const cases = suite.filter(({ id }) => wanted === undefined || wanted.includes(id));
if (cases.length === 0) {
    console.error(`No such case. Cases: ${suite.map(({ id }) => id).join(", ")}`);
    process.exit(1);
}
const efforts = (values.effort ?? (values.suite === "effort" ? "low,medium,high" : "high")).split(",");

const out = join(homedir(), ".cache/agent-evals/results", new Date().toISOString().replaceAll(/[:.]/gu, "-"));
mkdirSync(out, { recursive: true });

interface Job {
    effort: string;
    evalCase: EvalCase;
    rep: number;
}
const queue: Job[] = Array.from({ length: Number(values.reps) }, (_, rep) =>
    cases.flatMap((evalCase) => efforts.map((effort) => ({ effort, evalCase, rep })))
).flat();
const scores: { costUsd: number; effort: string; id: string; outputTokens: number; score: number }[] = [];

let broken = 0;

const runJob = async ({ effort, evalCase, rep }: Job) => {
    const name = `${evalCase.id}-${effort}-${rep}`;
    const dir = createSandbox(evalCase.base ?? head, arm);
    try {
        evalCase.setup?.(dir);
        const run = await runClaude(dir, evalCase.prompt, {
            effort,
            log: join(out, `${name}.jsonl`),
            minutes: Number(values.minutes),
            model: values.model,
        });
        const checks = await evalCase.grade(run);
        const score = checks.filter(({ pass }) => pass).length / checks.length;
        const { costUsd, outputTokens, turns } = run;
        scores.push({ costUsd, effort, id: evalCase.id, outputTokens, score });
        appendFileSync(
            join(out, "runs.jsonl"),
            `${JSON.stringify({ arm, checks, costUsd, effort, id: evalCase.id, model: values.model, outputTokens, rep, score, turns })}\n`
        );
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
            broken += 1;
            console.error(`BROKEN ${job.evalCase.id}-${job.effort}-${job.rep}: ${String(error).slice(0, 300)}`);
            process.exitCode = 1;
        }
    }
};
await Promise.all(Array.from({ length: Number(values.jobs) }, work));

const mean = (numbers: number[]) => numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
const label = arm === "." ? "this checkout" : arm.slice(0, 9);
console.log(`\n${values.suite} on ${label}, ${values.model}`);
for (const effort of efforts) {
    const rows = scores.filter((row) => row.effort === effort);
    for (const { id } of cases) {
        const own = rows.filter((row) => row.id === id);
        if (own.length > 0) {
            console.log(`  ${effort.padEnd(7)}${id.padEnd(28)}${own.map(({ score }) => score.toFixed(2)).join(" ")}`);
        }
    }
    if (rows.length > 0) {
        const tokens = Math.round(mean(rows.map((row) => row.outputTokens)));
        console.log(
            `${effort}: score ${mean(rows.map(({ score }) => score)).toFixed(3)}, ${tokens} output tokens and $${mean(rows.map((row) => row.costUsd)).toFixed(2)} per run at API prices`
        );
    }
}
if (broken > 0) {
    console.log(`${broken} broken runs (timeout, crash or usage limit) are left out of these scores. Run them again.`);
}
console.log(`Transcripts: ${out}`);
