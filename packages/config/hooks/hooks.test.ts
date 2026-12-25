import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

const HOOKS = resolve(import.meta.dirname, "../../../.claude/hooks");

// Every command here is one an agent ran, with names shortened.
describe("guard-bash", () => {
    const run = (command: string) =>
        spawnSync(join(HOOKS, "guard-bash.sh"), { input: JSON.stringify({ tool_input: { command } }) }).status;

    it.each([
        "cat apps/app/.env.schema",
        "cd apps/native; sed -n 1,40p .env.schema",
        "cat deploy/self-hosting/.env.example",
        "sed -i 's#a#\" + (process.env.LIST) + \"#' chunks.mjs",
        'grep -rn "git commit --no-verify" docs',
        "vp run --filter @outlayr/money test",
        'git commit -m "fix(app): x\n\npnpm is gone"',
        "cat > a.md <<'EOF'\npnpm install\ndon't pass --no-verify\nEOF",
        `git commit -m "$(cat <<'EOF'\nfix(app): x\n\npnpm is gone\nEOF\n)"`,
        "grep -rn 'x; pnpm install' docs",
        "ssh dev uptime && rg 'pnpm install' docs",
        "ssh dev uptime && cat > notes.md <<'EOF'\nUse\n`pnpm install`\nEOF",
        "cat > notes.py <<'PY'\nrun bash -c or eval \npnpm install\nPY",
    ])("lets %s through", (command) => {
        expect(run(command)).toBe(0);
    });

    it.each([
        "cat packages/backend/.env.local",
        'cat "packages/backend/.env.local"',
        "cat .env",
        "cat .env* src/env.ts 2>/dev/null",
        "cat apps/app/.env.schema apps/app/.env.local",
        "sed 's/=.*/=<redacted>/' .env.local",
        "bash -c 'cat .env.local'",
        'git commit -qm "feat(app): x" --no-verify',
        `git commit -m "it's half done" --no-verify && echo 'ok'`,
        "cd apps/app && pnpm install",
        "cd apps/app\npnpm install",
        "cat > a.md <<'EOF'\nnotes\nEOF\npnpm install",
        "grep a <<<word\npnpm install",
        "cat > a.md <<EOF2\nnotes\nEOF2\npnpm install",
        "cat packages/backend/.env.example.local",
        "cat /tmp/test.env",
        'echo "$(pnpm --version)"',
        `echo "$(date)" && git commit -m "x" --no-verify`,
        "git commit -m x \\\n  --no-verify",
        "bash -lc 'cd apps/app && pnpm test'",
        "bash -c 'pnpm test'",
        "bash -lc 'git commit --no-verify -m wip'",
        `bash -c 'git commit -m "x" --no-verify'`,
        "bash <<'EOF'\npnpm install\nEOF",
        "cat <<'EOF' | sh\npnpm install\nEOF",
        "cat <<'EOF'|bash\npnpm install\nEOF",
        "ssh mac 'zsh -l' <<'EOF'\npnpm install\nEOF",
        "cat <<'EOF' | ssh mac 'zsh -l'\npnpm install\nEOF",
        "cat <<EOF\n$(pnpm --version)\nEOF",
        'git commit -m "$(date)" --no-verify',
        "git commit -m x '--no-verify'",
        `ssh mac 'zsh -l -c "cd ~/x && pnpm install"'`,
        "printf '%s' 'Use <<EOF in the example'\npnpm install\nEOF",
        `bash -c 'git commit -m '"$message"' --no-verify'`,
        "cat /tmp/process.env",
        "cat apps/app/process.env.local",
    ])("blocks %s", (command) => {
        expect(run(command)).toBe(2);
    });
});

describe("check-edited-file", () => {
    let root = "";
    beforeAll(() => {
        root = mkdtempSync(join(tmpdir(), "check-edited-file-"));
        mkdirSync(join(root, "bin"));
        mkdirSync(join(root, "apps/native"), { recursive: true });
    });

    afterAll(() => rmSync(root, { recursive: true }));

    // Stands in for `vp`: records where and on what it ran, then fails with the given output.
    const run = (output: string) => {
        writeFileSync(join(root, "bin/vp"), `#!/bin/sh\necho "$PWD $*" > "${root}/ran"\necho "${output}"\nexit 1\n`);
        chmodSync(join(root, "bin/vp"), 0o755);
        return spawnSync(join(HOOKS, "check-edited-file.sh"), {
            cwd: join(root, "apps/native"),
            encoding: "utf-8",
            env: { ...process.env, CLAUDE_PROJECT_DIR: root, PATH: `${join(root, "bin")}:${process.env.PATH}` },
            input: JSON.stringify({ tool_input: { file_path: join(root, "apps/native/a.ts") } }),
        });
    };

    it("checks the edited file from the root after a cd, and hands the agent what is left", () => {
        const { status, stderr } = run("no-shadow [apps/native/a.ts:1:1]");
        expect(readFileSync(join(root, "ran"), "utf-8")).toBe(
            `${root} check --fix --no-error-on-unmatched-pattern ${root}/apps/native/a.ts\n`
        );
        expect(status).toBe(2);
        expect(stderr).toContain("no-shadow");
    });

    it("does not blame the edit when vp cannot start", () => {
        expect(run("error: Failed to download Node.js runtime").status).toBe(1);
    });
});
