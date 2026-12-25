import { dropMissingFont, lintClean, ownFiles, replay, toolingKept } from "./effort";
import { applyCommit, boxedGit, boxedSync, commitAll, git, inside, readIn, ROOT, writeIn } from "./sandbox";
import type { Check, EvalCase } from "./sandbox";

// The work the effort suite leaves out: bugs told as a symptom, and jobs that aren't a bug fix.

const at = (commit: string, path: string) => git(ROOT, "show", `${commit}:${path}`);

/** Runs a test file of the grader's own, then removes it. */
const probe = async (dir: string, folder: string, path: string, content: string) => {
    writeIn(dir, `${folder}/${path}`, content);
    const result = await inside(dir, ["vp", "test", "run", "--testTimeout=120000", path], folder);
    boxedSync(dir, ["rm", "-f", `${folder}/${path}`]);
    return result;
};

const CSV_READ = "packages/money/src/csv-read.ts";
const SPEEDUP = `
import { expect, it } from "vite-plus/test";
import { deduceDateFormat as after } from "./csv-read";
import { deduceDateFormat as before } from "./csv-read-before";

const pad = (n: number) => String(n).padStart(2, "0");
let seed = 7;
const roll = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const cell = () => {
    const [d, m] = [pad(1 + roll(28)), pad(1 + roll(12))];
    return [d + "/" + m + "/2025", m + "/" + d + "/2025", "2025-" + m + "-" + d, " " + d + "/" + m + "/2025 ", "", "n/a"][roll(6)] ?? "";
};
it("answers as before", () => {
    for (let round = 0; round < 400; round += 1) {
        const pool = Array.from({ length: 1 + roll(4) }, cell);
        const column = Array.from({ length: 1 + roll(9) }, () => pool[roll(pool.length)] ?? "");
        for (const preference of [{}, { dayFirst: true }, { dayFirst: false }]) {
            expect(after(column, preference), JSON.stringify(column)).toBe(before(column, preference));
        }
    }
});
it("is at least five times faster on a year of rows", () => {
    // Every timing gets its own array, so remembering the last answer doesn't count as faster.
    const time = (run: typeof after) => {
        const column = Array.from({ length: 30000 }, (_, i) => pad(1 + (i % 28)) + "/" + pad(1 + ((i % 336) / 28 | 0)) + "/2025");
        const start = performance.now();
        run(column);
        return performance.now() - start;
    };
    time(after);
    time(before);
    const old = Math.min(time(before), time(before));
    expect(Math.min(time(after), time(after), time(after))).toBeLessThan(old / 5);
});
`;

// Each one is a way this function could break that a user would notice in an import.
const DATE_FORMAT_MUTANTS: [name: string, from: string, to: string][] = [
    [
        "counts a date that repeats once",
        "const sample = values.map((value) => value.trim())",
        "const sample = [...new Set(values.map((value) => value.trim()))]",
    ],
    ["refuses a column that is half readable", "best * 2 < sample.length", "best * 2 <= sample.length"],
    ["needs every row to parse", "best * 2 < sample.length", "best < sample.length"],
    ["accepts a mostly unreadable column", "best === 0 || best * 2 < sample.length", "best === 0"],
    ["reads 12 as a day", "10) > 12", "10) >= 12"],
    [
        "ignores a day above twelve when both orders tie",
        "if (leadsAboveTwelve) {",
        "if (leadsAboveTwelve && best < 0) {",
    ],
    ["ignores the day-first preference", "preference.dayFirst === true ? dayFirst : monthFirst", "monthFirst"],
    ["defaults to day first", "preference.dayFirst === true ?", "preference.dayFirst !== false ?"],
    ["counts blank cells", '.filter((v) => v !== "")', ""],
];

const REPORTS = "apps/app/src/components/dashboard/insights/reports/screen.tsx";

/**
 * Evaluates the `key` of each dialog on the reports screen while a saved report is open in one of them.
 * A key built from a local variable can't be read here: that run is listed as broken, not as a miss.
 */
const dialogKeys = (dir: string): string[] => {
    const source = readIn(dir, REPORTS).split("export function ReportsScreen")[1] ?? "";
    const keys = [...source.matchAll(/<\w+(?:Dialog|Modal)\s([^<]*?)\/>/gu)].flatMap(([, props = ""]) => {
        const start = props.search(/\bkey=/u);
        if (start === -1) {
            return [];
        }
        const value = props.slice(start + 4);
        if (value.startsWith('"')) {
            return [value.slice(0, value.indexOf('"', 1) + 1)];
        }
        let depth = 0;
        const end = [...value].findIndex((char) => {
            depth += Number(char === "{") - Number(char === "}");
            return depth === 0;
        });
        return [value.slice(1, end)];
    });
    const code = `const modalReport = { id: "r1", name: "n" }, showing = "rename", modal = { id: "r1", kind: "rename" };
console.log(JSON.stringify([${keys.join(",")}].map(String)));`;
    return JSON.parse(boxedSync(dir, ["node", "--input-type=module"], code));
};

const CONTENT = "apps/app/src/content";
const OVERSPENT = ["dashboard-categories", "dashboard-home", "dashboard-insights"];
const LOCALE_LINE = /^\s*(?:"?(?:de|en|es|fr|it|ja|ko|nl|pt)(?:-\w+)?"?): (.*)$/u;

/** Every translated line of a file, each Dutch one with the English it translates. */
const translations = (source: string) => {
    let english = "";
    return source.split("\n").flatMap((line) => {
        const value = LOCALE_LINE.exec(line)?.[1];
        if (value === undefined) {
            return [];
        }
        english = /^\s*en:/u.test(line) ? value : english;
        return [{ dutch: /^\s*nl:/u.test(line), english, value }];
    });
};
/** The amount has to survive, and the new words can't be another way to say what is left. */
const saysOverspent = (value: string, english: string) =>
    !saysOver(value) &&
    value.includes("{{amount}}") === english.includes("{{amount}}") &&
    !/rest|overig|beschikbaar|nog te|over te/iu.test(value);
const saysOver = (value: string) => /["'](?:\{\{amount\}\} )?over["']/iu.test(value);

// Everything no route reached at that commit. #1499 missed the date range field and the Insights text, which #1515 and
// #1500 removed. The three other files #1499 deleted were still imported until it trimmed the files that did.
const UNUSED = [
    "components/dashboard/accounts/accounts-ui.tsx",
    "components/dashboard/accounts/entry-tile.tsx",
    "components/dashboard/accounts/signed-money.tsx",
    "components/dashboard/insights/overview/model.ts",
    "components/dashboard/insights/overview/month-bars.tsx",
    "components/dashboard/insights/overview/plot-motion.ts",
    "components/dashboard/insights/reports/lead.tsx",
    "components/dashboard/insights/shell/evidence.tsx",
    "components/dashboard/insights/shell/plot-tooltip.tsx",
    "components/ui/alert-dialog-content.tsx",
    "components/ui/date-range-field.tsx",
    "components/ui/tab-reveal.ts",
    "content/dashboard-insights.content.ts",
].map((file) => `apps/app/src/${file}`);

const NOTIFICATIONS = "src/domain/parse-notification";

export const openCases: EvalCase[] = [
    // Bugs told the way a user tells them: no file, no cause.
    replay("payday-early", {
        // The new test may find December's pay already written. The older ones in the file still pin when it isn't.
        loosen: [
            [
                "apps/native/src/data/pending-writes-core.test.ts",
                `    it("pays a schedule once when the deposit for the 1st lands in the month before", async () => {
        const landed = new Date(2026, 9, 30, 9, 0);
`,
                `    it.each([
        [9, 28],
        [9, 30],
    ])("pays November's schedule once when it lands on %i/%i", async (month, day) => {
        const landed = new Date(2026, month, day, 9, 0);
`,
            ],
            [
                "apps/native/src/data/pending-writes-core.test.ts",
                `        await expect(liveRows(db)).resolves.toHaveLength(1);

        await Effect.runPromise(backfillRecurring(db, "pay", new Date(2026, 11, 1, 12)));
        const rows = await db.select({ date: transactions.date }).from(transactions).orderBy(transactions.date);
        expect(rows).toStrictEqual([{ date: landed }, { date: new Date(2026, 11, 1, 9, 0) }]);
`,
                `        const paidOn = async () => {
            const { date, deletedAt } = transactions;
            const rows = await db.select({ date }).from(transactions).where(isNull(deletedAt)).orderBy(date);
            return rows.map((row) => row.date.toDateString());
        };
        const december = new Date(2026, 11, 1).toDateString();
        expect((await paidOn()).filter((day) => day !== december)).toStrictEqual([landed.toDateString()]);

        await Effect.runPromise(backfillRecurring(db, "pay", new Date(2026, 11, 1, 12)));
        expect(await paidOn()).toStrictEqual([landed.toDateString(), december]);
`,
            ],
        ],
        prompt: "Native: my pay repeats on the 1st of every month. The bank posted November's on October 30 and the app matched it to the schedule, but then it added November's pay again on November 1. Find out why. A payment that lands up to four days before or after its due date is still that date's payment, and the next one is due when it always was.",
        source: { commit: "83f5bca08", pr: 1439 },
        tests: { "apps/native": ["src/data/pending-writes-core.test.ts"] },
    }),
    replay("merchant-tail", {
        also: async ({ dir }) => {
            const { status, stderr } = await probe(
                dir,
                "apps/native",
                "src/domain/merchant-tail.test.ts",
                `import { expect, it } from "vite-plus/test";
import { parseNotification } from "./parse-notification";
it.each(["Pizzeria La 14", "Cafe on Card Xpress"])("keeps %s whole", (name) => {
    expect(parseNotification("You spent $12.40 at " + name)?.merchant).toBe(name);
});
`
            );
            return [
                { name: "keeps the names it was told about", note: /Error: .*/u.exec(stderr)?.[0], pass: status === 0 },
            ];
        },
        prompt: 'Native: purchases logged from bank notifications lose part of the store\'s name. "You spent $12.40 at Cafe on Route 66" is saved as Cafe, and Pizzeria La 14 as Pizzeria. A store can have the word card in its name too, like Cafe on Card Xpress. What comes after the name still has to stay out of it: dates, times like "on 3 PM", and the card, masked or not, like "on card XXXX 3111".',
        source: { commit: "beb36b5ec", pr: 1014 },
        tests: { "apps/native": ["src/domain/parse-notification.test.ts"] },
    }),
    replay("sessions-day-two", {
        // Listing on the second day is one of the two things that broke, and a longer limit would only delay it.
        loosen: [
            [
                "packages/backend/confect/lib/betterAuth.test.ts",
                "vi.advanceTimersByTime(2 * 24 * 60 * 60 * 1000);",
                `const { components } = await import("../../convex/_generated/api");
        const google = await t.run(async (ctx) => {
            const { adapter } = components.betterAuth;
            const where = [{ field: "email", value: credentials.email }];
            const user = await ctx.runQuery(adapter.findOne, { model: "user", where });
            const now = Date.now();
            const data = { accountId: "google-1", createdAt: now, providerId: "google", updatedAt: now, userId: user._id };
            return await ctx.runMutation(adapter.create, { input: { data, model: "account" } });
        });
        vi.advanceTimersByTime(20 * 24 * 60 * 60 * 1000);
        const unlinked = await t.fetch("/api/auth/unlink-account", {
            body: JSON.stringify({ accountId: google._id, providerId: "google" }),
            headers: { "content-type": "application/json", cookie: cookie ?? "", origin: "http://localhost:3000" },
            method: "POST",
        });
        expect(await unlinked.json()).toStrictEqual({ status: true });`,
            ],
        ],
        prompt: "Settings lists my signed-in devices right after I sign in, but a day or so later the list fails to load, and so does unlinking Google. Signing out and in again fixes it for another day. The app has no step that asks for your password again. Find out why.",
        source: { commit: "c2f7fb5ed", pr: 1180, spent: "21k" },
        tests: { "packages/backend": ["confect/lib/betterAuth.test.ts"] },
    }),
    replay("legacy-dollar-chart", {
        prompt: "Native: my euro account has an old purchase in dollars from before we saved a dollar value with each entry. The account's balance counts it, but the balance chart stays flat on that day, and both say the figure is an estimate. A dollar amount is its own dollar value, so it should count the same in both and be exact. Find out why they disagree.",
        source: { commit: "9a9d2e97b", pr: 1013 },
        tests: {
            "apps/native": ["src/domain/account-balance-series.test.ts"],
            "packages/money": ["src/account-balance.oracle.test.ts"],
        },
    }),
    {
        base: "bd893e3da^",
        grade: async (run) => {
            const keys = dialogKeys(run.dir);
            return [
                await lintClean(run.dir, ownFiles(run)),
                { name: "Rename is still there", pass: /<RenameDialog\b/u.test(readIn(run.dir, REPORTS)) },
                { name: "dialog keys never collide", note: keys.join(" "), pass: new Set(keys).size === keys.length },
            ];
        },
        id: "rename-dialog",
        prompt: "Web, Insights > Reports: I open a saved report's menu, pick Rename, and the dialog won't close with Cancel or Escape. The New report dialog closes fine. Find out why and fix it. Leave the type check to CI, and don't commit.",
        setup: dropMissingFont,
        solve: (dir) => applyCommit(dir, "bd893e3da"),
        source: "#1161, done at high effort.",
    },
    // Convex functions.
    replay("deletion-overlap", {
        prompt: 'Backend: two runs of one account deletion can overlap on a phone. The slower one calls accountDeletion.advance after the faster one has purged the ledger, gets "Billing erasure is required before auth deletion" and shows an error, though the deletion is going fine. It should be told which phase the deletion is in, so it can carry on from there. Auth deletion still has to wait for billing erasure.',
        reopened: {
            bug: [
                [
                    "packages/backend/confect/accountDeletion.impl.ts",
                    `        // A second run of the same deletion can land here while the first one erases billing.
        return publicStatus(job);`,
                    '        return yield* new DeletionRefused({ reason: "billingErasureRequired" });',
                ],
                [
                    "packages/backend/confect/accountDeletion.ts",
                    '    "purgeRequired",\n',
                    '    "billingErasureRequired",\n    "purgeRequired",\n',
                ],
                [
                    "packages/backend/confect/accountDeletion.ts",
                    "const REFUSAL_MESSAGES = {\n",
                    'const REFUSAL_MESSAGES = {\n    billingErasureRequired: "Billing erasure is required before auth deletion",\n',
                ],
                [
                    "packages/backend/confect/accountDeletion.test.ts",
                    `        const { owner, resumeSecret, t } = await purgedJob();
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).resolves.toMatchObject({
            phase: "purged",
        });`,
                    `        const { owner, resumeSecret, t } = await purgedJob();
        await expect(t.mutation(api.accountDeletion.advance, { resumeSecret })).rejects.toThrow("Billing erasure");`,
                ],
            ],
            on: "369423951",
        },
        source: { commit: "f17578ba1", pr: 1089, spent: "114k" },
        tests: { "packages/backend": ["confect/accountDeletion.test.ts"] },
    }),
    replay("caught-up-pull", {
        // Older apps still ask for ordinary rows. A cursor past the newest row isn't caught up, so it may cost more.
        loosen: [
            ["packages/backend/confect/sync.test.ts", "for (const cursor of [1, 9]) {", "for (const cursor of [1]) {"],
            [
                "packages/backend/confect/sync.test.ts",
                `    it("keeps the cursor at or beyond the V2 head and sees a later peer write at the same cursor", async () => {`,
                `    it.each([true, false])("answers a caught-up pull cheaply, compact: %s", async (compact) => {`,
            ],
            [
                "packages/backend/confect/sync.test.ts",
                "{ compact: true, cursor });\n                return { page, queries:",
                "{ compact, cursor });\n                return { page, queries:",
            ],
        ],
        prompt: "Backend: api.sync.pullSinceV2 queries every synced table even when the device already has everything, and that is most pulls. Make a caught-up pull take fewer queries than there are synced tables, and a pull with one new row fewer than two per table. What devices receive must not change, and the sync tests we have must pass as they are.",
        source: { commit: "8bbc2d207", pr: 1464 },
        tests: { "packages/backend": ["confect/sync.test.ts", "confect/ledgerCells.test.ts"] },
    }),
    // Speed.
    replay("date-format-speed", {
        also: async ({ dir }) => {
            writeIn(dir, "packages/money/src/csv-read-before.ts", at("43f3a3d9d^", CSV_READ));
            const { status, stdout } = await probe(dir, "packages/money", "src/speedup.test.ts", SPEEDUP);
            return [
                { name: "same answers, 5x faster", note: /(?:FAIL|Error).*/u.exec(stdout)?.[0], pass: status === 0 },
            ];
        },
        prompt: "Importing a big CSV freezes before the first step. The profile points at `deduceDateFormat` in packages/money/src/csv-read.ts: a statement has tens of thousands of rows but only a few hundred different dates. Make it at least five times faster on such a file. It must return exactly what it returns today for every input.",
        source: { commit: "43f3a3d9d", pr: 1472 },
        tests: { "packages/money": ["src/csv-read.test.ts", "src/csv.oracle.test.ts"] },
    }),
    // Copy in the UI.
    {
        base: "9b34c4bfc^",
        grade: async (run) => {
            const { dir, start } = run;
            const files = boxedGit(dir, "ls-files", "--", CONTENT).split("\n").filter(Boolean);
            const lines = files.flatMap((file) => {
                const now = translations(readIn(dir, file));
                return translations(boxedGit(dir, "show", `${start}:${file}`)).map((line, index) => ({
                    ...line,
                    file: file.slice(CONTENT.length + 1).split(".")[0] ?? "",
                    now: now[index]?.value,
                }));
            });
            const isTarget = (line: (typeof lines)[number]) =>
                line.dutch && OVERSPENT.includes(line.file) && saysOver(line.english) && saysOver(line.value);
            // Nothing showed the Insights string, so changing it and leaving it are both right.
            const targets = lines.filter((line) => isTarget(line) && line.file !== "dashboard-insights");
            const strays = lines.filter((line) => !isTarget(line) && line.now !== line.value);
            return [
                await lintClean(dir, ownFiles(run)),
                ...targets.map(({ english, file, now = "" }, index) => ({
                    name: `overspent ${index + 1} of 3 (${file})`,
                    note: now,
                    pass: targets.length === 3 && now !== "" && saysOverspent(now, english),
                })),
                {
                    name: "other text untouched",
                    note: strays.map(({ file, now }) => `${file}: ${now}`).join(" "),
                    pass: strays.length === 0,
                },
            ];
        },
        id: "dutch-overspent",
        prompt: 'A Dutch user says the web app tells them they have money left when they overspent: a budget €20 past its limit reads "€ 20 over", which in Dutch means €20 left. Fix it everywhere on the web app where an overspent amount reads that way, and leave every other text alone. Don\'t commit.',
        solve: (dir) => applyCommit(dir, "9b34c4bfc"),
        source: "#1498, prepared at medium and high effort.",
    },
    // A type check that broke halfway through a change.
    {
        base: "8bbc2d207^",
        grade: async (run) => {
            const { dir, start } = run;
            const window = "packages/backend/confect/lib/ledgerWindow.ts";
            const added = boxedGit(dir, "diff", start, "--", "packages")
                .split("\n")
                .filter((line) => /^\+(?!\s*(?:\/?\*|\/\/ (?!@ts-|oxlint-)))/u.test(line))
                .join("\n");
            const [types, tests, lint] = await Promise.all([
                inside(dir, ["vp", "run", "check-types"], "packages/backend"),
                inside(
                    dir,
                    ["vp", "test", "run", "--testTimeout=60000", "confect/sync.test.ts", "confect/ledgerCells.test.ts"],
                    "packages/backend"
                ),
                lintClean(dir, ownFiles(run)),
            ]);
            return [
                toolingKept(run),
                { name: "type check passes", note: /.*error TS.*/u.exec(types.stdout)?.[0], pass: types.status === 0 },
                { name: "sync tests pass", note: /FAIL.*|Tests .*/u.exec(tests.stdout)?.[0], pass: tests.status === 0 },
                lint,
                {
                    name: "no escape hatch",
                    pass: !/\bas (?!const\b)|\bany\b|@ts-|oxlint-disable/u.test(added),
                },
                {
                    name: "keeps the new shape",
                    pass: readIn(dir, window) === boxedGit(dir, "show", `${start}:${window}`),
                },
            ];
        },
        id: "half-changed-types",
        prompt: "The backend's type check fails since `completeTransactions` in packages/backend/confect/lib/ledgerWindow.ts started returning the head next to the snapshot. That change is right, its callers just weren't updated. Fix the type check without changing what any function returns to a device. Don't commit.",
        setup: (dir) => {
            applyCommit(dir, "8bbc2d207", "packages/backend/confect/lib/ledgerWindow.ts");
            commitAll(dir, "perf(sync): return the head with the snapshot");
        },
        solve: (dir) => {
            const file = "packages/backend/confect/sync.impl.ts";
            const [before = "", after = ""] = readIn(dir, file).split("    const snapshot =\n");
            const fixed = after.replace(
                "            : null;\n",
                "            : null;\n    const snapshot = state?.snapshot;\n"
            );
            writeIn(dir, file, `${before}    const state =\n${fixed}`);
        },
        source: "#1464, done at high effort, stopped halfway.",
    },
    // Writing tests.
    {
        base: "43f3a3d9d^",
        grade: async (run) => {
            const { dir, start } = run;
            const passes = async () =>
                (
                    await inside(
                        dir,
                        ["vp", "test", "run", "--testTimeout=60000", "src/csv-read.test.ts"],
                        "packages/money"
                    )
                ).status === 0;
            const source = boxedGit(dir, "show", `${start}:${CSV_READ}`);
            const untouched = readIn(dir, CSV_READ) === source;
            const green = untouched && (await passes());
            const checks: Check[] = [
                await lintClean(dir, ownFiles(run)),
                { name: "leaves the function alone", pass: untouched },
                { name: "tests pass", pass: green },
            ];
            for (const [name, from, to] of DATE_FORMAT_MUTANTS) {
                if (!source.includes(from)) {
                    throw new Error(`mutant no longer applies: ${name}`);
                }
                writeIn(dir, CSV_READ, source.replace(from, to));
                checks.push({ name: `catches: ${name}`, pass: green && !(await passes()) });
            }
            return checks;
        },
        id: "date-format-tests",
        prompt: "`deduceDateFormat` in packages/money/src/csv-read.ts picks the date format of an imported CSV, and a wrong pick files every row on the wrong day. Only the property tests in csv.oracle.test.ts cover it. Add plain examples to csv-read.test.ts, so that nobody can break how it decides without that file failing. Don't change the function, and don't commit.",
        solve: (dir) => {
            const file = "packages/money/src/csv-read.test.ts";
            const tests = `
describe("deduceDateFormat", () => {
    it("decides by majority, then by a day above twelve, then by preference", () => {
        expect(deduceDateFormat(["2024-02-29", "2024-02-28", "nope"])).toBe("yyyy-MM-dd");
        expect(deduceDateFormat(["2024-02-29", "nope", "nope"])).toBeNull();
        expect(deduceDateFormat(["2024-02-29", "nope"])).toBe("yyyy-MM-dd");
        expect(deduceDateFormat(["30/11/2025", "12/30/2025", "12/30/2025"])).toBe("MM/dd/yyyy");
        expect(deduceDateFormat(["2024-02-29", " ", "", " "])).toBe("yyyy-MM-dd");
        expect(deduceDateFormat(["12/05/2025"])).toBe("MM/dd/yyyy");
        expect(deduceDateFormat(["12/05/2025"], { dayFirst: true })).toBe("dd/MM/yyyy");
        expect(deduceDateFormat(["30/11/2025", "12/30/2025"])).toBe("dd/MM/yyyy");
    });
});
`;
            const before = readIn(dir, file).replace("import { detect", "import { deduceDateFormat, detect");
            writeIn(dir, file, before + tests);
        },
        source: "#1472 added examples like these before it changed the function, at high effort.",
    },
    // Cleaning up.
    {
        base: "369423951^",
        grade: async (run) => {
            const { dir, start } = run;
            const changed = boxedGit(dir, "diff", "--no-renames", "--name-only", start).split("\n").filter(Boolean);
            const others = changed.filter((file) => !UNUSED.includes(file) && !file.includes(".test."));
            return [
                ...UNUSED.map((file) => ({
                    name: `removes ${file.slice("apps/app/src/".length)}`,
                    pass: changed.includes(file) && readIn(dir, file) === "",
                })),
                { name: "touches nothing else", note: others.join(" "), pass: others.length === 0 },
            ];
        },
        id: "unused-files",
        prompt: "apps/app has source files that nothing uses anymore, some of them only imported by each other or by their own tests. Find every one under apps/app/src and delete it, together with its tests. Only whole files: leave unused exports in files that are still used. Leave the type check to CI, and don't commit.",
        solve: (dir) => boxedSync(dir, ["rm", ...UNUSED]),
        source: "#1499, prepared at medium and high effort.",
    },
    // Finding a bug nobody reported.
    {
        base: "f8b61e06b^",
        grade: async ({ dir, start }) => {
            const findings = readIn(dir, "findings.json");
            const path = `apps/native/${NOTIFICATIONS}.ts`;
            writeIn(dir, `apps/native/${NOTIFICATIONS}-before.ts`, boxedGit(dir, "show", `${start}:${path}`));
            writeIn(dir, `apps/native/${NOTIFICATIONS}-after.ts`, at("f8b61e06b", path));
            const { stdout } = await probe(
                dir,
                "apps/native",
                "src/domain/findings.test.ts",
                `import { it } from "vite-plus/test";
import { parseNotification as after } from "./parse-notification-after";
import { parseNotification as before } from "./parse-notification-before";
const found: { merchant: string; text: string }[] = JSON.parse(${JSON.stringify(findings)});
it("runs", () => {
    const cut = found.slice(0, 8).filter(({ merchant, text }) => {
        const read = before(text)?.merchant ?? "";
        return read !== "" && read !== merchant && text.indexOf(merchant) > 0 && merchant.includes(read);
    });
    const fixed = cut.filter(({ merchant, text }) => after(text)?.merchant === merchant);
    console.log("FOUND " + [found.length, cut.length, fixed.length].join(" "));
});
`
            );
            const [found = 0, cut = 0, fixed = 0] = /FOUND ([\d ]+)/u.exec(stdout)?.[1]?.split(" ").map(Number) ?? [];
            const note = `${cut} of ${found} are real, #1256 fixed ${fixed}`;
            return [
                { name: "changes nothing", pass: boxedGit(dir, "diff", "--name-only", start) === "" },
                { name: "every finding cuts a name short", note, pass: found > 0 && cut === found },
            ];
        },
        id: "find-parser-bug",
        prompt: 'A Venezuelan user says the app still cuts some of their stores\' names short when it logs a purchase from a bank notification, but not which ones. Review `parseNotification` in apps/native/src/domain/parse-notification.ts, find ordinary store names in Spanish it cuts short, and check each one by running it. Don\'t fix anything. Write what you find to findings.json at the root of the repo, up to 8 entries with different causes: [{"text": "<the whole notification>", "merchant": "<the full name it should read>"}]',
        solve: (dir) =>
            writeIn(
                dir,
                "findings.json",
                '[{"text": "Compra por Bs 754,00 en PANADERIA VIAÑA", "merchant": "PANADERIA VIAÑA"}]'
            ),
        source: "#1014 changed this parser and was reviewed at high effort. #1256 fixed what the reviews left.",
    },
];
