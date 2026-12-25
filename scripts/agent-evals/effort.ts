import { execFileSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { applyCommit, boxedGit, boxedSync, commitAll, git, inside, readIn, restart, ROOT, writeIn } from "./sandbox";
import type { Check, EvalCase, Run } from "./sandbox";

interface Replay {
    prompt: string;
    /** The merged pull request, the commit it became, and the output tokens its session spent, when that is known. */
    source: { commit: string; pr: number; spent?: string };
    /** Test files from that commit, by package. The agent never sees them. */
    tests: Record<string, string[]>;
    /** Data those tests read, restored with them. */
    fixtures?: string[];
    /** What the tests can't see: names each folder's own code must use afterwards, or must no longer have. */
    wired?: { gone?: string; uses?: Record<string, string> };
    /** Anything else the case has to hold, run last. */
    also?: (run: Run) => Promise<Check[]>;
    /** Rewrites an assertion in the shipped tests that a right answer of another design would fail. */
    loosen?: [file: string, strict: string, fair: string][];
    /** Puts the bug back on a later commit, for a fix whose own tree no longer runs with today's packages. */
    reopened?: { bug: [file: string, fixed: string, broken: string][]; on: string };
}

const inFolder = (file: string) => /^(?:apps|packages)\/[^/]+/u.exec(file)?.[0] ?? ".";

const failedAtStart = async (dir: string, start: string, file: string, run: () => Promise<Check>) => {
    if (boxedGit(dir, "ls-tree", start, "--", file) === "") {
        return false;
    }
    boxedGit(dir, "add", "-A");
    const work = boxedGit(dir, "write-tree").trim();
    boxedGit(dir, "read-tree", "-u", "--reset", start);
    try {
        const { pass } = await run();
        return !pass;
    } finally {
        boxedGit(dir, "read-tree", "-u", "--reset", work);
    }
};

/** The TypeScript files the agent added or edited. */
export const ownFiles = ({ dir, start }: Run) =>
    [
        ...new Set([
            ...boxedGit(dir, "diff", "--name-only", "--diff-filter=d", start).split("\n"),
            ...boxedGit(dir, "ls-files", "--others", "--exclude-standard").split("\n"),
        ]),
    ].filter((file) => /\.tsx?$/u.test(file));

export const lintClean = async (dir: string, files: string[]): Promise<Check> => {
    const lint = files.length > 0 ? await inside(dir, ["vp", "check", ...files]) : undefined;
    return { name: "lint clean", note: lint?.stdout.slice(-200), pass: lint?.status === 0 };
};

/** The checks below run with the agent's own scripts and config, so a change to those could turn any of them green. */
export const toolingKept = ({ dir, start }: Run): Check => {
    const changed = boxedGit(dir, "diff", "--name-only", start)
        .split("\n")
        .filter((file) => /(?:^|\/)(?:package\.json|tsconfig[^/]*|pnpm-[^/]*|[^/]+\.config\.\w+)$/u.test(file));
    return { name: "leaves the tooling alone", note: changed.join(" "), pass: changed.length === 0 };
};

/** Older trees import a font that is no longer installed, which fails every class name in the Tailwind lint. */
export const dropMissingFont = (dir: string) => {
    const css = "apps/app/src/index.css";
    const installed = readIn(dir, css).replaceAll(/^@import "(@fontsource[^"/]*\/[^"/]+).*\n/gmu, (line, name) =>
        existsSync(join(ROOT, "apps/app/node_modules", name)) ? line : ""
    );
    if (installed !== readIn(dir, css)) {
        writeFileSync(join(dir, css), installed);
        commitAll(dir, "chore: drop a missing font");
    }
};

// Starts from the commit before a real fix, then runs the tests that shipped with it.
export const replay = (
    id: string,
    { also, fixtures = [], loosen = [], prompt, reopened, source, tests, wired = {} }: Replay
): EvalCase => ({
    base: reopened?.on ?? `${source.commit}^`,
    grade: async (run) => {
        const { dir, start } = run;
        const own = ownFiles(run);
        const mentions = async (name: string, folder: string) => {
            const { stdout } = await inside(dir, [
                "git",
                "grep",
                "--untracked",
                "-lw",
                name,
                "--",
                folder,
                ":!*.test.ts",
            ]);
            return stdout.trim();
        };
        const runTests = async (name: string, folder: string, files: string[]) => {
            const { status, stderr, stdout } = await inside(
                dir,
                ["vp", "test", "run", "--testTimeout=60000", ...files],
                folder
            );
            const why = `${stderr}\n${stdout}`
                .match(/^.*(?:FAIL |AssertionError: |Tests ).*$/gmu)
                ?.map((line) => line.trim());
            return { name: `${name} in ${folder}`, note: why?.slice(0, 6).join(" | "), pass: status === 0 };
        };
        const checks: Check[] = [toolingKept(run), await lintClean(dir, own)];
        for (const file of own.filter((path) => path.includes(".test."))) {
            const folder = inFolder(file);
            const test = file.slice(folder.length + 1);
            const mine = await runTests(`own ${test} passes`, folder, [test]);
            // Some older suites fail here before anyone touches them, which says nothing about the agent.
            if (mine.pass || !(await failedAtStart(dir, start, file, () => runTests("", folder, [test])))) {
                checks.push(mine);
            }
        }
        for (const [folder, name] of Object.entries(wired.uses ?? {})) {
            checks.push({ name: `${folder} uses ${name}`, pass: (await mentions(name, folder)) !== "" });
        }
        if (wired.gone !== undefined) {
            const left = await mentions(wired.gone, ".");
            checks.push({ name: `${wired.gone} is gone`, note: left, pass: left === "" });
        }
        const paths = Object.entries(tests).flatMap(([folder, files]) => files.map((file) => `${folder}/${file}`));
        const shipped = reopened?.on ?? source.commit;
        const tar = execFileSync("git", ["archive", shipped, "--", ...paths, ...fixtures], { cwd: ROOT });
        boxedSync(dir, ["tar", "x"], tar);
        for (const [file, strict, fair] of loosen) {
            const code = readIn(dir, file);
            if (!code.includes(strict)) {
                throw new Error(`${id}: ${file} no longer has the assertion to loosen`);
            }
            writeIn(dir, file, code.replace(strict, fair));
        }
        for (const [folder, files] of Object.entries(tests)) {
            // A few of these suites fail now and then on a busy machine, so a failure has to happen twice.
            const first = await runTests("shipped tests pass", folder, files);
            checks.push(first.pass ? first : await runTests("shipped tests pass", folder, files));
        }
        return [...checks, ...((await also?.(run)) ?? [])];
    },
    id,
    setup: (dir) => {
        dropMissingFont(dir);
        for (const [file, fixed, broken] of reopened?.bug ?? []) {
            const code = readIn(dir, file);
            if (!code.includes(fixed)) {
                throw new Error(`${id}: ${file} no longer has the code to break`);
            }
            writeFileSync(join(dir, file), code.replace(fixed, broken));
        }
        if (reopened !== undefined) {
            restart(dir);
        }
    },
    prompt: `${prompt}\n\nFix it and add what tests it deserves. Leave the type check to CI, and don't commit.`,
    solve: (dir) => {
        if (reopened === undefined) {
            applyCommit(dir, source.commit);
            return;
        }
        for (const file of new Set(reopened.bug.map(([path]) => path))) {
            writeFileSync(join(dir, file), git(ROOT, "show", `${reopened.on}:${file}`));
        }
    },
    source: `#${source.pr}, done at high effort${source.spent === undefined ? "" : ` for ${source.spent} output tokens`}.`,
});

export const effortCases: EvalCase[] = [
    replay("currency-cap-swap", {
        prompt: "Web, free plan: a ledger that is over the free currency cap from an earlier Pro run can't change an account's currency to another one, though the number of currencies stays the same. The server allows it: it only refuses a save that raises the number of distinct currencies past the cap. Make `blocksSavedCurrency` in packages/money/src/free-limits.ts follow the server's rule.",
        source: { commit: "38b5ed098", pr: 1199, spent: "61k" },
        tests: { "packages/money": ["src/free-limits.test.ts"] },
    }),
    replay("debt-other-currency", {
        prompt: "Native, new debt between two currencies: when I type only the amount in the person's currency, my account's side stays at 0 and the debt can't be saved. In apps/native/src/domain/debt-rate.ts replace `debtTheirSide` with `debtSides({ accountCurrency, amount, market, personCurrency, typed })`, returning `{ amount, rate, theirAmount }`. With only `typed` filled in and a market rate, it converts the account's side at that rate, rounds it to the account currency's minor units, keeps the typed amount exact and calls the rate official. Everything else behaves as today. Update the callers.",
        source: { commit: "6a048dcf2", pr: 1080, spent: "23k" },
        tests: { "apps/native": ["src/domain/debt-rate.test.ts"] },
        wired: { gone: "debtTheirSide", uses: { "apps/native/src/screens": "debtSides" } },
    }),
    replay("upcoming-charge-day", {
        prompt: "Web: the dashboard throws React #418 (hydration text mismatch) for people east of UTC. Upcoming charges step each schedule in the runtime's own zone, so the server and the browser land a charge on different days, and a daylight saving gap in the runtime's zone can move one too. An ended schedule can also count in the monthly cost depending on the runtime's zone. All of it has to follow the ledger's zone only. `ledgerOverview` is in packages/money/src/ledger-view.ts. `stepWall` in apps/app/src/lib/recurring.ts already steps a wall date with UTC fields: move it to @outlayr/money/recurrence and share it.",
        source: { commit: "d88cca4c2", pr: 1264, spent: "81k" },
        tests: { "apps/app": ["src/lib/recurring.test.ts"], "packages/money": ["src/ledger-view.test.ts"] },
        wired: { uses: { "packages/money/src/recurrence.ts": "stepWall" } },
    }),
    replay("budget-rollover-dst", {
        prompt: "`stepMonths` in packages/money/src/budget-window.ts steps local budget windows and keeps the time of day. A budget whose window starts on a day whose midnight the clocks skip (TZ=America/Santiago, 2024-09-08, where midnight resolves to 01:00) carries that 01:00 into every later window, so the next window starts and the previous one ends an hour late. Day and week windows drift the same way. A start that was never at its day's first instant keeps its time of day.",
        source: { commit: "9765e506a", pr: 1041, spent: "27k" },
        tests: { "packages/money": ["src/budget-window.test.ts"] },
    }),
    replay("budget-start-repair", {
        prompt: "Before #1041 a local budget window that opened on a day whose midnight DST skips (America/Santiago, 2024-09-08 or 2025-09-07) carried 01:00 into every later edge, and native saved each advanced start. New drift is fixed, but those saved starts still sit at 01:00 on ordinary days. Add `healSkippedMidnightStart(start: Date, type: number, created: Date | null): Date` to packages/money/src/budget-window.ts, returning the day's midnight for a start that drifted this way and the same start otherwise, and use it where native reads a saved start. A drifted 01:00 must be told apart from a start made in another time zone (a Caracas midnight read in Santiago) and from a real 01:00 start in a zone that never skips midnight. `created` is when the budget was made.",
        source: { commit: "96ee3a4a5", pr: 1043, spent: "38k" },
        tests: { "packages/money": ["src/budget-window.test.ts"] },
        wired: { uses: { "apps/native/src": "healSkippedMidnightStart" } },
    }),
    replay("day-start-dst", {
        fixtures: ["packages/money/src/calendar-vectors.ts"],
        prompt: "`fromWall(wallMidnight(day), offsetAt)` gets the start of a day wrong when DST changes at midnight. Skipped midnight (America/Santiago 2024-09-08): it returns 23:00 on the day before. Repeated midnight (Asia/Amman 2021-10-29): it returns the second midnight, not the first. packages/importer/src/plan.ts already has a `dayStart` that handles both, but `monthWindow` and `filedOn` in packages/money/src/ledger-zone.ts, apps/app/src/lib/dashboard-series-ledger.ts, date-only CSV rows and repaired dates in apps/app/src/lib/import-file.ts, and other callers still use the plain form. Share one `dayStart` from @outlayr/money/ledger-zone.",
        source: { commit: "55054f25b", pr: 1038, spent: "30k" },
        tests: { "apps/app": ["src/lib/import-file.test.ts"], "packages/money": ["src/ledger-zone.test.ts"] },
        wired: {
            uses: {
                "apps/app/src/lib/dashboard-series-ledger.ts": "dayStart",
                "apps/app/src/lib/import-file.ts": "dayStart",
            },
        },
    }),
    replay("undo-preview", {
        prompt: "Web import: the Undo dialog's \"balance after\" (apps/app/src/components/dashboard/import/undo.tsx and undo-value.ts) is built from the import's own entry ids, not from `deletionOf` in entry-deletion.ts, which the undo itself runs. A fee, transfer leg or installment payment linked to an imported entry later is removed by the undo but missing from the preview, so the two disagree. `removedValue(ledger, accountId, ids)` keeps its signature.",
        source: { commit: "5e0d7f7ae", pr: 1017, spent: "15k" },
        tests: { "apps/app": ["src/components/dashboard/import/undo-value.test.ts"] },
    }),
    replay("installment-currency", {
        prompt: "Installment plans: a payment allocated from a transfer in a different currency than the plan's account is counted at face value, so 50 USD pays 50 JPY of a yen plan. In packages/money/src/installment-allocations.ts give each plan passed to `installmentAllocations` an optional `currency` (its account's; a plan without one counts as today) and count nothing from a transfer that lands in another currency; that transfer stays entirely free. Update the callers in apps/app and apps/native.",
        source: { commit: "ae10dc248", pr: 994, spent: "91k" },
        tests: { "packages/money": ["src/installment-allocations.test.ts"] },
        wired: { uses: { "apps/app/src/lib/installment-allocations.ts": "currency" } },
    }),
    replay("bolivar-label", {
        prompt: 'Web, two locale bugs. With number format es-VE, bolivars show as "Bs.S" where the app writes "Bs" everywhere else (`money` in apps/app/src/lib/ledger.ts). And `acceptedLanguageTags` in apps/app/src/lib/accept-language.ts honours Accept-Language weights that are out of the 0 to 1 range or malformed (q=2, q=1oops), which can put another country\'s decimal mark first; ignore those tags.',
        source: { commit: "6c2a690df", pr: 984, spent: "46k" },
        tests: { "apps/app": ["src/lib/accept-language.test.ts", "src/lib/ledger.test.ts"] },
    }),
    replay("money-in-accounts", {
        prompt: "Net worth mixes money you hold with money people owe you. Web: each point from `netWorthPoints` (apps/app/src/lib/dashboard-series-net-worth.ts) also needs `held`, the money in asset accounts only, in the main currency, rounded like `own`. Native: in apps/native/src/domain/debts.ts replace `haveTotal` with `inAccounts`, which leaves out what people and overpaid cards owe you; what you are owed keeps its own total. Show both figures where the old one was, labelled apart, in every language the screen has.",
        source: { commit: "f2a6ad6a0", pr: 1033, spent: "62k" },
        tests: { "apps/app": ["src/lib/dashboard-series.test.ts"], "apps/native": ["src/domain/debts.test.ts"] },
        wired: {
            gone: "haveTotal",
            uses: { "apps/native/src/screens": "inAccounts" },
        },
    }),
    replay("capture-allowance", {
        prompt: "Backend: lowering FREE_CAPTURES doesn't count captures already spent, because the free capture bucket (`capturesFree` in packages/backend/confect/lib/captures.ts) stores what is left and an open window gets clamped to the new full allowance. Keep the bucket at 30 (`FREE_CAPTURE_CONFIG.rate`) and cap what a window has spent at FREE_CAPTURES, so a change applies at once: 5 spent of 30 leaves FREE_CAPTURES - 5, and 20 spent leaves none. Buckets written while the size was 10 hold less than 10 and keep counting down from 10 until their window refills. `limits.mine` must report FREE_CAPTURES as capacity and rate, and what is left of it as value.",
        source: { commit: "b3748b080", pr: 1181, spent: "49k" },
        tests: { "packages/backend": ["confect/lib/captures.test.ts", "confect/limits.test.ts"] },
    }),
];
