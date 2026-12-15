import { execFileSync } from "node:child_process";
import { existsSync, globSync, lstatSync, readFileSync } from "node:fs";
import { posix } from "node:path";

const index = readFileSync("docs/README.md", "utf-8");
const missing = globSync("docs/{internals,operations}/**/*.md").filter(
    (file) => !index.includes(`(./${file.slice("docs/".length)})`)
);
if (missing.length > 0) {
    console.error(`List these in docs/README.md:\n${missing.join("\n")}`);
    process.exitCode = 1;
}
const notMarkdown = globSync("docs/**/*", { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.endsWith(".md"))
    .map((entry) => `${entry.parentPath}/${entry.name}`);
if (notMarkdown.length > 0) {
    console.error(`docs/ is markdown only; put screenshots, data and proof in the PR:\n${notMarkdown.join("\n")}`);
    process.exitCode = 1;
}

const SECTION_REF =
    /((?:docs\/(?:[\w.-]+\/)*)?[\w-]+\.md)`? ?§ ?(\d+(?:\.\d+)*)|§ ?(\d+(?:\.\d+)*) of `?(docs\/[\w./-]+\.md)/gu;
const sections = (cited) => {
    const path = cited.startsWith("docs/")
        ? cited
        : ["internals", "operations"].map((dir) => `docs/${dir}/${cited}`).find((file) => existsSync(file));
    return path === undefined || !existsSync(path)
        ? null
        : new Set([...readFileSync(path, "utf-8").matchAll(/^#{2,} (\d+(?:\.\d+)*)[.\s]/gmu)].map((match) => match[1]));
};
let grep = "";
try {
    grep = execFileSync("git", ["grep", "-nE", "§ ?[0-9]", "--", ":!*.md"], { encoding: "utf-8" });
} catch (error) {
    // git grep exits 1 when nothing matches.
    if (error.status !== 1) {
        throw error;
    }
}
const dangling = grep.split("\n").flatMap((line) =>
    [...line.matchAll(SECTION_REF)]
        .map((match) => ({ doc: match[1] ?? match[4], section: match[2] ?? match[3] }))
        .filter(({ doc, section }) => !sections(doc)?.has(section))
        .map(({ doc, section }) => `${line.split(":").slice(0, 2).join(":")} cites ${doc} §${section}`)
);
if (dangling.length > 0) {
    console.error(
        `These cite a docs section that does not exist; point at the code or fix the number:\n${dangling.join("\n")}`
    );
    process.exitCode = 1;
}

// A backticked token with a slash is a repo path when it starts at a top-level entry, or names a file under a folder
// the repo has. Bare filenames, rule ids and server paths are names, not paths. A path resolves from the root, the
// doc's folder, or as the tail of a repo path.
const git = (args, input) => execFileSync("git", args, { encoding: "utf-8", input });
const tracked = git(["ls-files", "--cached", "--others", "--exclude-standard"])
    .split("\n")
    .filter((file) => file !== "" && existsSync(file));

// `npx convex ai-files install/update` writes this block back; it tells agents to read the raw Convex guidelines first.
const convexBlock = tracked.filter(
    (file) => /(?:^|\/)AGENTS\.md$/u.test(file) && readFileSync(file, "utf-8").includes("<!-- convex-ai-start -->")
);
if (convexBlock.length > 0) {
    console.error(
        `Delete the Convex AI block; packages/backend/AGENTS.md points at Confect and the guidelines:\n${convexBlock.join("\n")}`
    );
    process.exitCode = 1;
}
const known = new Set(
    tracked.flatMap((file) => file.split("/").map((_, end, parts) => parts.slice(0, end + 1).join("/")))
);
const knownPaths = [...known];
const topLevel = new Set(tracked.map((file) => file.split("/")[0]));
const folderNames = new Set(tracked.flatMap((file) => file.split("/").slice(0, -1)));
const vendoredSkills = new Set(Object.keys(JSON.parse(readFileSync("skills-lock.json", "utf-8")).skills));
const docsWithPaths = tracked.filter(
    (file) =>
        /(?:^|\/)AGENTS\.md$/u.test(file) ||
        /^docs\/(?:internals|operations)\/.+\.md$/u.test(file) ||
        (/^\.agents\/skills\/.+\.md$/u.test(file) && !vendoredSkills.has(file.split("/")[2]))
);
const isPath = (token) => {
    const segments = token.replace(/\/$/u, "").split("/");
    return topLevel.has(segments[0]) || (folderNames.has(segments[0]) && /\.[a-z][\w-]*$/iu.test(segments.at(-1)));
};
const resolves = (doc, token) =>
    known.has(token) ||
    known.has(posix.normalize(posix.join(posix.dirname(doc), token))) ||
    knownPaths.some((path) => path.endsWith(`/${token}`));
// Expo Router groups like `(tabs)` are folder names; other parentheses mean code.
const isCode = (raw) => /^[/@~]|:\/\/|[<>$*{}()=|,?'"]/u.test(raw.replaceAll(/(?<=^|\/)\([\w-]+\)(?=\/|$)/gu, "group"));
const unresolved = docsWithPaths.flatMap((doc) => {
    let fenced = false;
    return readFileSync(doc, "utf-8")
        .split("\n")
        .flatMap((line, lineIndex) => {
            if (/^\s*```/u.test(line)) {
                fenced = !fenced;
            }
            return fenced
                ? []
                : [...line.matchAll(/`([^`\s]*\/[^`\s]*)`/gu)].map((match) => ({
                      at: `${doc}:${lineIndex + 1}`,
                      raw: match[1],
                  }));
        })
        .filter(({ raw }) => !isCode(raw))
        .map(({ at, raw }) => {
            const token = raw.replace(/(?::\d+)+$|#.*$/u, "").replace(/\/$/u, "");
            // `./` and `../` always mean a path, from the doc's folder.
            return /^\.\.?(?:\/|$)/u.test(token)
                ? { at, relative: true, token: posix.normalize(posix.join(posix.dirname(doc), token)) }
                : { at, relative: false, token };
        })
        .filter(({ relative, token }) =>
            relative ? token !== "." && !known.has(token) : isPath(token) && !resolves(doc, token)
        );
});
// Generated and local-only paths (node_modules, .convex, credentials) are fine to name. Each folder on the way down
// is asked too, stopping at a symlink: git refuses a path beyond one.
const ancestors = (token) => {
    const segments = token.split("/");
    const paths = [];
    for (let end = 1; end <= segments.length; end += 1) {
        const path = segments.slice(0, end).join("/");
        if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
            paths.push(path);
            break;
        }
        paths.push(path, `${path}/`);
    }
    return paths;
};
const absent = unresolved
    .filter(({ token }) => !existsSync(token))
    .map((entry) => {
        const token = posix.normalize(entry.token);
        return { ...entry, paths: token === ".." || token.startsWith("../") ? [] : ancestors(token) };
    });
let ignored = new Set();
try {
    ignored = new Set(
        git(["check-ignore", "--no-index", "--stdin"], absent.flatMap(({ paths }) => paths).join("\n")).split("\n")
    );
} catch (error) {
    // check-ignore exits 1 when nothing is ignored.
    if (error.status !== 1) {
        throw error;
    }
}
const stale = absent
    .filter(({ paths }) => !paths.some((path) => ignored.has(path)))
    .map(({ at, token }) => `${at} ${token}`);
if (stale.length > 0) {
    console.error(
        `These backticked paths do not exist; point at the current file or drop the path:\n${stale.join("\n")}`
    );
    process.exitCode = 1;
}
