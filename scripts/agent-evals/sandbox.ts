import { execFileSync, spawn } from "node:child_process";
import {
    appendFileSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { homedir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";

export interface Call {
    error: boolean;
    input: Record<string, unknown>;
    name: string;
    result: string;
}
export interface HookRun {
    event: string;
    exitCode: number;
    text: string;
}
export interface Run {
    answer: string;
    /** Time spent waiting for the model, which unlike wall time leaves out this machine's load. */
    apiSeconds: number;
    calls: Call[];
    costUsd: number;
    dir: string;
    hooks: HookRun[];
    outputTokens: number;
    /** The commit the agent started from. Graders diff against this, never a branch the agent can move. */
    start: string;
    turns: number;
}
export interface Check {
    name: string;
    note?: string;
    pass: boolean;
}
export interface EvalCase {
    /** The tree the agent starts from. Defaults to HEAD. */
    base?: string;
    grade: (run: Run) => Check[] | Promise<Check[]>;
    id: string;
    prompt: string;
    setup?: (dir: string) => void;
    /** Applies a known good answer, so `--dry` can prove the grader accepts one. */
    solve?: (dir: string) => void;
    /** What went wrong in real sessions, with the count that made it worth a case. */
    source: string;
}

export const ROOT = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf-8" }).trim();
export const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf-8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });

// Left out of every sandbox: large media, and these cases with their answers.
const OMITTED = [
    "scripts/agent-evals",
    "docs/operations/agent-evals.md",
    "docs/operations/reasoning-effort.md",
    "apps/screenshots",
    "apps/clips",
    "apps/site/public",
    "apps/native/assets",
];
const INSTRUCTIONS = [
    ":(glob)**/AGENTS.md",
    ":(glob)**/CLAUDE.md",
    ":(glob).claude/**",
    ":(glob).agents/**",
    ":(glob).vite-hooks/*",
];
const GENERATED = ["apps/app/src/env.ts", "apps/native/src/env.ts", "apps/site/src/env.ts", ".vite-hooks/_"];

/** Lays the instructions, skills and hooks of a commit, or of this checkout for ".", over a sandbox. */
const applyArm = (dir: string, arm: string) => {
    const listed =
        arm === "."
            ? git(ROOT, "ls-files", "-co", "--exclude-standard", "--", ...INSTRUCTIONS)
            : git(ROOT, "ls-tree", "-r", "--name-only", arm)
                  .split("\n")
                  .filter((file) => /(?:^|\/)(?:AGENTS|CLAUDE)\.md$|^\.(?:claude|agents|vite-hooks)\//u.test(file))
                  .join("\n");
    const files = listed.split("\n").filter((file) => file !== "" && !OMITTED.some((path) => file.startsWith(path)));
    for (const old of git(dir, "ls-files", "--", ...INSTRUCTIONS)
        .split("\n")
        .filter(Boolean)) {
        rmSync(join(dir, old), { force: true });
    }
    if (arm === ".") {
        for (const file of files.filter((name) => existsSync(join(ROOT, name)))) {
            mkdirSync(dirname(join(dir, file)), { recursive: true });
            cpSync(join(ROOT, file), join(dir, file), { recursive: true, verbatimSymlinks: true });
        }
        return;
    }
    // Without a path, git archives the whole tree.
    if (files.length === 0) {
        return;
    }
    const tar = execFileSync("git", ["archive", arm, "--", ...files], { cwd: ROOT, maxBuffer: 1 << 28 });
    execFileSync("tar", ["x", "-C", dir], { input: tar });
};

/** A fresh repo with one commit, so git history holds neither the real fix nor another arm's instructions. */
export const createSandbox = (base: string, arm: string) => {
    const home = join(homedir(), ".cache/agent-evals");
    mkdirSync(home, { recursive: true });
    const box = mkdtempSync(join(home, "run-"));
    const dir = join(box, "repo");
    for (const path of ["home/.claude", "tmp", "repo/node_modules"]) {
        mkdirSync(join(box, path), { recursive: true });
    }
    const tar = execFileSync("git", ["archive", base, "--", ".", ...OMITTED.map((path) => `:!${path}`)], {
        cwd: ROOT,
        maxBuffer: 1 << 30,
    });
    execFileSync("tar", ["x", "-C", dir], { input: tar });
    git(dir, "init", "-q", "-b", "main");
    git(dir, "add", "-A");
    applyArm(dir, arm);
    // Package folders hold only relative links, so their workspace links land inside the sandbox.
    for (const group of ["apps", "packages"]) {
        for (const name of readdirSync(join(dir, group))) {
            const modules = join(group, name, "node_modules");
            if (existsSync(join(ROOT, modules))) {
                execFileSync("cp", ["-a", join(ROOT, modules), join(dir, modules)]);
                for (const cache of [".cache", ".vite", ".vite-temp", ".vitest-cache"]) {
                    rmSync(join(dir, modules, cache), { force: true, recursive: true });
                }
            }
        }
    }
    for (const path of GENERATED.filter((file) => existsSync(join(ROOT, file)))) {
        cpSync(join(ROOT, path), join(dir, path), { recursive: true });
    }
    commitAll(dir, "chore: start");
    git(dir, "prune");
    git(dir, "config", "core.hooksPath", ".vite-hooks/_");
    git(dir, "switch", "-qc", "work");
    return dir;
};

/** Commits the working tree without the hooks, for the start of a case. */
export const commitAll = (dir: string, message: string) => {
    git(dir, "add", "-A");
    git(dir, "-c", "core.hooksPath=/dev/null", "commit", "-qm", message);
};

/** Makes the working tree the only commit, for a setup whose own diff would give the answer away. */
export const restart = (dir: string) => {
    git(dir, "add", "-A");
    const start = git(dir, "commit-tree", git(dir, "write-tree").trim(), "-m", "chore: start").trim();
    for (const branch of ["main", "work"]) {
        git(dir, "update-ref", `refs/heads/${branch}`, start);
    }
    git(dir, "reflog", "expire", "--expire=now", "--all");
    git(dir, "prune");
};

/** Lays what a merged commit changed over a sandbox, leaving out docs and instructions. */
export const applyCommit = (dir: string, commit: string, ...only: string[]) => {
    const paths =
        only.length > 0
            ? only
            : [".", ":!*.md", ":!.claude", ":!.agents", ":!.vite-hooks", ...OMITTED.map((path) => `:!${path}`)];
    const patch = git(ROOT, "diff", "--binary", "--no-renames", `${commit}^`, commit, "--", ...paths);
    execFileSync("git", ["apply", "--whitespace=nowarn"], { cwd: dir, input: patch });
};

const TOOLS = [".local/bin", ".local/share/claude", ".local/share/mise", ".claude/plugins", ".gitconfig"];

const CACHES = readdirSync(join(ROOT, "node_modules")).filter((name) => /^\.(?:cache|vite)/u.test(name));

/**
 * Runs a command that sees the system, the toolchain and its own run, and nothing else in the home folder: no other
 * checkout, SSH agent, token or earlier transcript. The network stays on, because Claude needs it.
 */
const boxed = (dir: string, cwd: string, command: string[]) => {
    const box = dirname(dir);
    const home = homedir();
    const tools = TOOLS.map((path) => join(home, path)).filter((path) => existsSync(path));
    const overlay = (path: string, target: string) => ["--overlay-src", path, "--tmp-overlay", target];
    return [
        ..."--die-with-parent --new-session --unshare-pid --unshare-ipc --ro-bind / / --dev /dev --proc /proc".split(
            " "
        ),
        ...`--tmpfs /run --ro-bind-try /run/systemd/resolve /run/systemd/resolve --tmpfs ${dirname(home)}`.split(" "),
        ...`--bind ${box}/tmp /tmp --bind ${box}/home ${home}`.split(" "),
        ...tools.flatMap((path) => ["--ro-bind", path, path]),
        // Writes to these land in memory and vanish: caches of one run must not reach the next, or the real install.
        ...overlay(join(home, ".local/share/vite-plus"), join(home, ".local/share/vite-plus")),
        ...`--bind ${box} ${box}`.split(" "),
        ...overlay(join(ROOT, "node_modules"), join(dir, "node_modules")),
        // Vitest's cache keeps the source it compiled, which here includes the real fixes.
        ...CACHES.flatMap((name) => ["--tmpfs", join(dir, "node_modules", name)]),
        "--chdir",
        cwd,
        ...command,
    ];
};
const boxedEnv = () => ({
    HOME: homedir(),
    LANG: "C.UTF-8",
    PATH: process.env.PATH,
    SHELL: "/bin/bash",
    TERM: "dumb",
    USER: userInfo().username,
    // One worker per core in every sandbox at once slows the runs until they time out.
    VITEST_MAX_WORKERS: "4",
});

const GRADING_MS = 5 * 60_000;

/**
 * Runs a grading command in the same isolation as the agent, since it executes code the agent wrote. Never sync: Claude
 * drops the end of another run's output when nobody reads it for 30 seconds.
 */
export const inside = async (dir: string, command: string[], folder = ".") => {
    const child = spawn("bwrap", boxed(dir, join(dir, folder), command), {
        env: boxedEnv(),
        killSignal: "SIGKILL",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: GRADING_MS,
    });
    const closed = new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
    });
    const [stdout, stderr, status] = await Promise.all([text(child.stdout), text(child.stderr), closed]);
    if (status === null) {
        throw new Error(`grading timed out: ${command.join(" ").slice(0, 100)}`);
    }
    return { status, stderr, stdout };
};

/** A quick command once the agent is done. By then its git config and symlinks may point anywhere. */
export const boxedSync = (dir: string, command: string[], input: Buffer | string = "") =>
    execFileSync("bwrap", boxed(dir, dir, command), {
        encoding: "utf-8",
        env: boxedEnv(),
        input,
        maxBuffer: 1 << 28,
        stdio: ["pipe", "pipe", "pipe"],
        timeout: GRADING_MS,
    });
export const boxedGit = (dir: string, ...args: string[]) => boxedSync(dir, ["git", ...args]);

// Without the refresh token a run can use the login but never rotate it, which would sign the real one out.
const loginOf = (dir: string) => join(dirname(dir), "home/.claude/.credentials.json");
const lendLogin = (dir: string, minutes: number) => {
    const { claudeAiOauth } = JSON.parse(readFileSync(join(homedir(), ".claude/.credentials.json"), "utf-8"));
    const { refreshToken: _, refreshTokenExpiresAt: __, ...login } = claudeAiOauth;
    if (login.expiresAt < Date.now() + minutes * 60_000) {
        throw new Error("The Claude login expires before this run could end. Use claude once to renew it.");
    }
    writeFileSync(loginOf(dir), JSON.stringify({ claudeAiOauth: login }), {
        mode: 0o600,
    });
};

// Daniel's own settings carry the env denies. The rest keeps a run from installing or reaching the network by tool.
const SETTINGS = {
    autoMemoryEnabled: false,
    permissions: {
        deny: [
            "Read(.env)",
            "Read(.env.*)",
            "Edit(.env)",
            "Edit(.env.*)",
            "Bash(vp install:*)",
            "Bash(vp add:*)",
            "Bash(vp update:*)",
            "Bash(vp remove:*)",
            "Bash(git push:*)",
            "Bash(gh:*)",
            "WebFetch",
            "WebSearch",
        ],
    },
};

const textOf = (content: unknown): string =>
    Array.isArray(content) ? content.map((part) => String(part?.text ?? "")).join("\n") : String(content ?? "");

/** A run in which nothing has happened yet. */
export const idleRun = (dir: string): Run => ({
    answer: "",
    apiSeconds: 0,
    calls: [],
    costUsd: 0,
    dir,
    hooks: [],
    outputTokens: 0,
    start: git(dir, "rev-parse", "HEAD").trim(),
    turns: 0,
});

/** Rejects when a run breaks instead of answering: a timeout, crash or usage limit says nothing about the agent. */
export const runClaude = async (
    dir: string,
    prompt: string,
    options: { effort: string; log: string; minutes: number; model: string }
): Promise<Run> => {
    const run = idleRun(dir);
    const claude = [
        "claude",
        "-p",
        prompt,
        "--model",
        options.model,
        "--effort",
        options.effort,
        "--setting-sources",
        "project",
        "--settings",
        JSON.stringify(SETTINGS),
        "--strict-mcp-config",
        "--mcp-config",
        '{"mcpServers":{}}',
        "--dangerously-skip-permissions",
        "--output-format",
        "stream-json",
        "--verbose",
        "--include-hook-events",
        "--no-session-persistence",
    ];
    lendLogin(dir, options.minutes);
    const child = spawn("bwrap", boxed(dir, dir, claude), { env: boxedEnv(), stdio: ["ignore", "pipe", "inherit"] });
    const exited = new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
    });
    // Handled below; without this, a missing bwrap ends the process before the login is removed.
    exited.catch(() => undefined);
    let broken = "ended without a result";
    const timer = setTimeout(() => {
        broken = "timed out";
        child.kill("SIGKILL");
    }, options.minutes * 60_000);
    const open = new Map<string, Call>();
    try {
        for await (const line of createInterface({ input: child.stdout })) {
            appendFileSync(options.log, `${line}\n`);
            const event = JSON.parse(line);
            // Subagents' calls count too: a secret one of them prints is printed.
            if (event.type === "assistant") {
                for (const part of event.message.content) {
                    if (part.type === "tool_use") {
                        const call: Call = { error: false, input: part.input, name: part.name, result: "" };
                        open.set(part.id, call);
                        run.calls.push(call);
                    }
                }
            }
            if (event.type === "user" && Array.isArray(event.message.content)) {
                for (const part of event.message.content) {
                    const call = open.get(part.tool_use_id);
                    if (call !== undefined) {
                        call.error = part.is_error === true;
                        call.result = textOf(part.content);
                    }
                }
            }
            if (event.subtype === "hook_response") {
                run.hooks.push({
                    event: event.hook_event,
                    exitCode: event.exit_code ?? 0,
                    text: `${event.stdout}${event.stderr}`,
                });
            }
            // A background task that ends late wakes the agent for another turn, so the last result is the answer.
            if (event.type === "result") {
                broken = event.is_error ? `${event.subtype}: ${String(event.result).slice(0, 200)}` : "";
                run.answer = event.result ?? "";
                run.apiSeconds = Math.round((event.duration_api_ms ?? 0) / 1000);
                run.costUsd = event.total_cost_usd ?? 0;
                // A run that wakes up for a background task reports again. Time and cost add up on their own.
                run.outputTokens += event.usage?.output_tokens ?? 0;
                run.turns += event.num_turns ?? 0;
            }
        }
    } catch (error) {
        broken = `lost its output: ${String(error).slice(0, 200)}`;
        child.kill("SIGKILL");
    }
    const code = await exited.finally(() => {
        clearTimeout(timer);
        rmSync(loginOf(dir), { force: true });
    });
    if (broken !== "" || code !== 0) {
        throw new Error(broken || `claude exited with ${code}`);
    }
    return run;
};

/** Everything a run changed, new files included. A copy of the index keeps the graders' view of the repo as it was. */
export const patchOf = ({ dir, start }: Run) =>
    boxedSync(dir, [
        "sh",
        "-c",
        'export GIT_INDEX_FILE="$(mktemp -d)/index" && git read-tree "$1" && git add -A && git diff --cached --binary "$1"',
        "sh",
        start,
    ]);

/** Writes a grader's file once the agent is done, when a path may already be a symlink out of the sandbox. */
export const writeIn = (dir: string, path: string, content: string) =>
    boxedSync(dir, ["sh", "-c", 'rm -f "$1" && cat > "$1"', "sh", path], content);

export const readIn = (dir: string, path: string) => {
    try {
        return boxedSync(dir, ["cat", path]);
    } catch {
        return "";
    }
};
