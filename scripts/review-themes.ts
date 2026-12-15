// Ranks recurring CodeRabbit findings by theme and by what the agent did about them.
// Usage: vpx scripts/review-themes.ts [--limit <comments>] [--repo <owner/name>] [--dump <file.tsv>]
// Runbook: docs/operations/review-themes.md.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values } = parseArgs({
    options: {
        dump: { type: "string" },
        limit: { default: "500", type: "string" },
        repo: { type: "string" },
    },
});
const limit = Number(values.limit);
if (!Number.isInteger(limit) || limit < 1) {
    console.error(`--limit takes a positive whole number of comments, not ${values.limit}`);
    process.exit(1);
}
const repo =
    values.repo ??
    execFileSync("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"]).toString().trim();

interface ReviewComment {
    body: string;
    id: number;
    inReplyTo: number | null;
    path: string;
    pr: string;
    user: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const toComment = (raw: unknown): ReviewComment | null => {
    if (!isRecord(raw) || !isRecord(raw.user) || typeof raw.body !== "string" || typeof raw.id !== "number") {
        return null;
    }
    return {
        body: raw.body,
        id: raw.id,
        inReplyTo: typeof raw.in_reply_to_id === "number" ? raw.in_reply_to_id : null,
        path: typeof raw.path === "string" ? raw.path : "",
        pr: typeof raw.pull_request_url === "string" ? (raw.pull_request_url.split("/").at(-1) ?? "") : "",
        user: typeof raw.user.login === "string" ? raw.user.login : "",
    };
};

const fetchComments = (): ReviewComment[] => {
    const comments: ReviewComment[] = [];
    for (let page = 1; comments.length < limit; page += 1) {
        const url = `repos/${repo}/pulls/comments?per_page=100&page=${page}&sort=created&direction=desc`;
        const batch: unknown = JSON.parse(execFileSync("gh", ["api", url], { maxBuffer: 64 * 1024 * 1024 }).toString());
        if (!Array.isArray(batch) || batch.length === 0) {
            break;
        }
        comments.push(...batch.flatMap((raw) => toComment(raw) ?? []));
    }
    return comments.slice(0, limit);
};

const SEVERITIES = ["Critical", "Major", "Minor", "Trivial"] as const;
type Severity = (typeof SEVERITIES)[number];
const HEADER =
    /^\*\*<picture>.*?<\/picture> (Critical|Major|Minor|Trivial)\*\* · \*\*([^*]+)\*\*(?: · \*\*([^*]+)\*\*)?/gmu;

interface Finding {
    category: string;
    effort: string;
    id: number;
    path: string;
    pr: string;
    severity: Severity;
    title: string;
}

// The analysis chain and fix prompt sit in <details> blocks, and the chain can carry bold lines of its own.
const withoutDetails = (text: string) => {
    let depth = 0;
    return text
        .split("\n")
        .filter((line) => {
            const opens = line.match(/<details\b/gu)?.length ?? 0;
            const closes = line.match(/<\/details>/gu)?.length ?? 0;
            const outside = depth === 0 && opens === 0;
            depth = Math.max(0, depth + opens - closes);
            return outside && closes === 0;
        })
        .join("\n");
};

const isSeverity = (value: string | undefined): value is Severity => SEVERITIES.some((severity) => severity === value);

const toFindings = (comment: ReviewComment): Finding[] => {
    const body = withoutDetails(comment.body);
    const headers = [...body.matchAll(HEADER)];
    return headers.flatMap((header, index) => {
        const start = (header.index ?? 0) + header[0].length;
        const segment = body.slice(start, headers[index + 1]?.index ?? body.length);
        const title = /^\*\*(?!<)(.+?)\*\*\s*$/mu.exec(segment)?.[1];
        const [, severity, category = "", effort = ""] = header;
        if (!isSeverity(severity) || title === undefined) {
            return [];
        }
        return [{ category, effort, id: comment.id, path: comment.path, pr: comment.pr, severity, title }];
    });
};

const OUTCOMES = ["fixed", "declined", "other", "unanswered"] as const;
type Outcome = (typeof OUTCOMES)[number];

// Agent replies open with one of a few verbs or name the fixing commit; matched on the start of the reply.
// CodeRabbit appends a check mark when it sees a fix land.
const FIXED = /^(?:fixed|done in)\b|\b(?:fixed|pushed|landed) in [\da-f]{7,}/iu;
// "Partly fixed" answers a comment carrying several findings differently for each, so it counts as neither.
const PARTLY = /^partly\b/iu;
const DECLINED =
    /^(?:declin|dismiss|keeping|not changing|leaving|not fixing|not adding|no change|out of scope|skipping|this mirrors|this is on purpose|stopping here)/iu;
const reasonOf = (body: string) => body.replaceAll(/^> .*\n/gmu, "").trim();

const declineReasonOf = (replies: readonly ReviewComment[]) => {
    const text = replies.map((reply) => reasonOf(reply.body)).join("\n");
    return DECLINE_REASONS.find(([, pattern]) => pattern.test(text))?.[0] ?? "other";
};

const outcomeOf = (root: ReviewComment, replies: readonly ReviewComment[]): Outcome => {
    const answers = replies.map((reply) => reasonOf(reply.body));
    if (answers.some((answer) => PARTLY.test(answer))) {
        return "other";
    }
    if (answers.some((answer) => FIXED.test(answer))) {
        return "fixed";
    }
    if (answers.some((answer) => DECLINED.test(answer))) {
        return "declined";
    }
    if (root.body.includes("✅ Confirmed as addressed")) {
        return "fixed";
    }
    return answers.length > 0 ? "other" : "unanswered";
};

// Why the agent declined, read from the whole reply. First match wins.
const DECLINE_REASONS: readonly (readonly [string, RegExp])[] = [
    [
        "already on main",
        /\bon `?main`?\b|\bunchanged from\b|\bpredates\b|\bexisting behavio|\bisn't new\b|\bnot new in\b|\bpre-?existing\b/iu,
    ],
    [
        "owner decision or by design",
        /\b(?:owner|Daniel)\b|\bdecided\b|\bon purpose\b|\bby design\b|\bintended\b|\bintentional|\bchosen\b/iu,
    ],
    [
        "follow-up or out of scope",
        /\bfollow.?up\b|\bseparate PR\b|\bout of scope\b|\bfor this PR\b|\bbeyond this PR\b/iu,
    ],
    ["rare case", /\brare\b|\bedge case\b|\bunlikely\b|\bnarrow\b|\bwould need\b|\bneeds .* fail/iu],
    ["repo rule says otherwise", /\brule\b|AGENTS\.md|docs\/internals|\bconvention\b|\bprecedent\b/iu],
];

interface Theme {
    name: string;
    path?: RegExp;
    title?: RegExp;
}

// First match wins, so path-scoped themes come before the title-only ones. Tune these when "unthemed" leads the table.
const THEMES: readonly Theme[] = [
    {
        name: "policy and legal wording",
        path: /\/content\/legal\//u,
        title: /privacy (?:policy|notice|copy)|\bdisclos|\bnotice (?:email|batch|date)|\beffective date|\bretention\b/iu,
    },
    {
        name: "docs and runbooks drift",
        path: /^(?:docs\/|\.agents\/skills\/|.*AGENTS\.md$|.*\.claude\/)|\/content\/posts\//u,
        title: /\b(?:document|runbook|readme|guide)\b|^(?:describe|state|qualify|point operators)\b/iu,
    },
    {
        name: "translations",
        title: /\btranslat|\bpluraliz|\bsingular\b|\bplural\b|\b(?:Spanish|English|Italian|Dutch|German|French|Korean|Japanese|Portuguese)\b/iu,
    },
    {
        name: "accessibility and layout",
        title: /\baccessib|\bscreen.reader|\baria-|\bkeyboard\b|\bfocus\b|\bVoiceOver\b|\bTalkBack\b|\boverflow|\bclipp|\bnarrow|\bviewport|\blarge text|\bwrap\b|\bhover\b|\bon phones\b|\bassistive\b/iu,
    },
    { name: "hide amounts", title: /\bhide.amounts|\bmask/iu },
    { name: "motion", title: /\banimat|\bmotion\b|\bNumberFlow\b|\btransition\b/iu },
    {
        name: "dates and time zones",
        title: /\btime ?zone|\bUTC\b|\bmidnight\b|\bcalendar\b|\b(?:local|opening|posting|filing|start|due|cutoff) (?:day|date)|\bmonth.(?:end|boundary|to.date)|\bday boundary|\bDST\b/iu,
    },
    {
        name: "currency and conversion",
        title: /\bcurrenc|\bexchange rate|\bconver(?:t|sion)\b|\bFX\b/iu,
    },
    {
        name: "amount sign and rounding",
        title: /\b(?:amount|expense|income) sign|\bminus\b|\bsigned\b|\bnegative\b|\bdirection\b|\bincome\b.*\bexpense|\bround|\bfraction digits|\bdecimal|\bcents?\b|\bprecision\b/iu,
    },
    {
        name: "races and replays",
        title: /\bconcurren|\brace\b|\boverlapping|\bseriali[sz]|\bin.flight|\bidempoten|\breplay|\bstale\b|\bnewer\b|\bwhile .*(?:sav|runs|pending|loading)|\bdouble.(?:tap|submit)|\btwice\b|\batomic|\binside the .*transaction|\block\b|\blease\b/iu,
    },
    {
        name: "failed writes and recovery",
        title: /\bretr(?:y|ies|yable)\b|\bbackoff|\brecover|\brollback|\bcompensat|\bwhen .* fails\b|\bafter .* fail|\bfailed\b.*\b(?:leave|keep|drop|lose)|\bpartial(?:ly)? (?:save|write|fail)/iu,
    },
    {
        name: "silent failures",
        title: /\bsilent|\bswallow|\berror (?:message|state)|\bfailure (?:message|state|notification)|^(?:report|show|surface|propagate|handle)\b.*\b(?:fail|error|reject)/iu,
    },
    {
        name: "auth, entitlement and consent",
        title: /\bentitle|\bPro\b|\bpaywall|\bauth(?:entic|oriz|\b)|\bsign.(?:in|out)|\bpermission|\bconsent|\bopt.(?:in|out)|\beligib|\bownership\b|\bguest\b/iu,
    },
    {
        name: "deletion and cleanup",
        title: /\bdelet|\berase|\bpurge|\btombston|\bcascade|\bcleanup\b|\borphan/iu,
    },
    {
        name: "filters, totals and counts",
        title: /\bfilter|\btotals?\b|\bcount|\bsums?\b|\baggregat/iu,
    },
    { name: "Effect conventions", title: /\bEffect\b|\bTaggedError|\bHttpClient|\bLayer\b|\bschema\b/u },
    {
        name: "parsers and input validation",
        title: /\bpars(?:e|er|ing)\b|\bmalformed|\bvalidat|\bNaN\b|\bnon.finite|\bregex|\bPDF\b|\bCSV\b|\bimport(?:s|ed)?\b/iu,
    },
];

const themeOf = (finding: Finding) =>
    THEMES.find((theme) => theme.path?.test(finding.path) === true || theme.title?.test(finding.title) === true)
        ?.name ?? "unthemed";

const comments = fetchComments();
const repliesByRoot = Map.groupBy(
    comments.filter((comment) => comment.inReplyTo !== null && !comment.user.endsWith("[bot]")),
    (comment) => comment.inReplyTo ?? 0
);
const rows = comments
    .filter((comment) => comment.inReplyTo === null && comment.user.startsWith("coderabbitai"))
    .flatMap((comment) =>
        toFindings(comment).map((finding) => ({
            declineReason: declineReasonOf(repliesByRoot.get(comment.id) ?? []),
            finding,
            outcome: outcomeOf(comment, repliesByRoot.get(comment.id) ?? []),
            theme: themeOf(finding),
        }))
    );

if (values.dump !== undefined) {
    writeFileSync(
        values.dump,
        rows
            .map(({ finding, outcome, theme }) =>
                [finding.id, theme, outcome, finding.severity, finding.category, finding.path, finding.title].join("\t")
            )
            .join("\n")
    );
}

const RECURRING = 3;
const SETTLED_REASONS = new Set(["already on main", "owner decision or by design", "repo rule says otherwise"]);
const ranked = [...Map.groupBy(rows, (row) => row.theme)]
    .map(([name, themed]) => {
        const count = (...outcomes: Outcome[]) => themed.filter((row) => outcomes.includes(row.outcome)).length;
        const fixed = count("fixed");
        const declined = count("declined");
        // Only a repo rule, an owner call or a pre-existing problem justifies telling the reviewer to stop.
        const settled = [...Map.groupBy(themed, (row) => (row.outcome === "declined" ? row.declineReason : ""))]
            .filter(([reason, group]) => SETTLED_REASONS.has(reason) && group.length >= RECURRING)
            .map(([reason]) => `reviewer instruction (${reason})`);
        const next = [fixed >= RECURRING ? "propose a check" : "", ...settled];
        const latest = themed[0]?.finding;
        return {
            cells: [
                name,
                themed.length,
                fixed,
                declined,
                count("other", "unanswered"),
                next.filter(Boolean).join(", "),
            ],
            latest: latest === undefined ? "" : `${latest.title} (#${latest.pr})`,
            total: themed.length,
        };
    })
    .toSorted((left, right) => right.total - left.total);

const totals = OUTCOMES.map((outcome) => `${outcome} ${rows.filter((row) => row.outcome === outcome).length}`);
console.log(`${repo}: ${comments.length} comments, ${rows.length} CodeRabbit findings (${totals.join(", ")})\n`);
console.log("| Theme | Findings | Fixed | Declined | Other | Next step | Latest |");
console.log("| --- | ---: | ---: | ---: | ---: | --- | --- |");
for (const row of ranked) {
    console.log(`| ${[...row.cells, row.latest.replaceAll("|", "\\|")].join(" | ")} |`);
}

const declined = rows.filter((row) => row.outcome === "declined");
console.log("\n| Why declined | Findings | Top themes |");
console.log("| --- | ---: | --- |");
for (const [reason, group] of [...Map.groupBy(declined, (row) => row.declineReason)].toSorted(
    (left, right) => right[1].length - left[1].length
)) {
    const themes = [...Map.groupBy(group, (row) => row.theme)]
        .toSorted((left, right) => right[1].length - left[1].length)
        .slice(0, 3)
        .map(([theme, themed]) => `${theme} ${themed.length}`);
    console.log(`| ${reason} | ${group.length} | ${themes.join(", ")} |`);
}
