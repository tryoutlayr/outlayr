import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

interface Loc {
    start?: { line?: number };
}

interface Finding {
    loc?: Loc | null;
    reason?: string;
}

interface CompilerEvent extends Finding {
    data?: string;
    detail?: { options?: Finding & { category?: string } };
    fnLoc?: Loc | null;
    kind: string;
}

interface AstNode {
    [key: string]: unknown;
    loc?: { start: { line: number } } | null;
    type: string;
}

const NATIVE_ROOT = resolve(import.meta.dirname, "..");
const SOURCE = /\.tsx?$/;
const NOT_SHIPPED = /\.(?:test\.tsx?|d\.ts)$/;
const BAILOUT_KINDS = new Set(["CompileError", "CompileSkip", "PipelineError"]);
const COMPONENT_OR_HOOK = /^(?:use[A-Z0-9]|[A-Z])/;
const HOOK_CALL = /^use(?:[A-Z0-9]|$)/;
// babel-preset-expo's opt-outs: widget functions render SwiftUI, not React.
const OPT_OUT = new Set(["widget", "use no memo", "use no forget"]);

// Each call builds a list's sections or a screen's totals from every row it shows. The compiler drops such a
// cache without a diagnostic when a value stays live across a later hook call, and every render then rebuilds
// it and hands the list new data. Keys are callee names, values the number of calls in the file.
const CACHED_CALLS: Record<string, Record<string, number>> = {
    "src/data/accounts.ts": { netWorthSeries: 1 },
    "src/data/use-insights.ts": { windowsOf: 2 },
    "src/screens/accounts/detail.tsx": { groupByDay: 1 },
    "src/screens/budgets/components/budget-detail-view.tsx": { groupByDay: 1 },
    "src/screens/log/index.tsx": { groupByDay: 2 },
    "src/screens/search/index.tsx": { groupByDay: 1 },
};

const nativeRequire = createRequire(join(NATIVE_ROOT, "package.json"));
const presetPath = nativeRequire.resolve("babel-preset-expo");
const babelRequire = createRequire(presetPath);

let events: CompilerEvent[] = [];
const options = {
    babelrc: false,
    caller: {
        bundler: "metro",
        isDev: false,
        isNodeModule: false,
        isServer: false,
        name: "metro",
        platform: "ios",
        supportsReactCompiler: true,
        supportsStaticESM: true,
    },
    code: false,
    configFile: join(NATIVE_ROOT, "babel.config.js"),
    cwd: NATIVE_ROOT,
    envName: "production",
    presets: [
        [
            presetPath,
            {
                "react-compiler": {
                    logger: {
                        logEvent: (_file: string, event: CompilerEvent) => {
                            events.push(event);
                        },
                    },
                },
            },
        ],
    ],
};

const babel: {
    transformFileSync: (
        file: string,
        babelOptions: typeof options & { ast?: boolean }
    ) => { ast?: AstNode | null } | null;
} = babelRequire("@babel/core");
const parser: { parse: (code: string, parserOptions: { plugins: string[]; sourceType: "module" }) => AstNode } =
    createRequire(babelRequire.resolve("@babel/core"))("@babel/parser");

const isAstNode = (value: unknown): value is AstNode =>
    typeof value === "object" && value !== null && "type" in value && typeof value.type === "string";

function walk(
    value: unknown,
    visit: (node: AstNode, ancestors: readonly AstNode[]) => void,
    ancestors: AstNode[] = []
) {
    if (typeof value !== "object" || value === null) {
        return;
    }
    const node = isAstNode(value) ? value : null;
    if (node) {
        visit(node, ancestors);
        ancestors.push(node);
    }
    for (const [key, child] of Object.entries(value)) {
        if (key !== "loc") {
            walk(child, visit, ancestors);
        }
    }
    if (node) {
        ancestors.pop();
    }
}

const calleeName = (node: AstNode) => {
    const { callee } = node;
    if (!isAstNode(callee)) {
        return undefined;
    }
    if (callee.type === "Identifier") {
        return String(callee.name);
    }
    return callee.type === "MemberExpression" && isAstNode(callee.property) ? String(callee.property.name) : undefined;
};

const declaredFunctions = (program: AstNode) => {
    const found: { name: string; node: AstNode }[] = [];
    for (const statement of program.body as AstNode[]) {
        const declaration =
            statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
                ? (statement.declaration as AstNode | null)
                : statement;
        if (declaration?.type === "FunctionDeclaration" && isAstNode(declaration.id)) {
            found.push({ name: String(declaration.id.name), node: declaration });
        } else if (declaration?.type === "VariableDeclaration") {
            for (const declarator of declaration.declarations as AstNode[]) {
                const { id, init } = declarator;
                if (
                    isAstNode(id) &&
                    isAstNode(init) &&
                    (init.type === "ArrowFunctionExpression" || init.type === "FunctionExpression")
                ) {
                    found.push({ name: String(id.name), node: init });
                }
            }
        }
    }
    return found;
};

const optsOut = (fn: AstNode) =>
    isAstNode(fn.body) &&
    Array.isArray(fn.body.directives) &&
    fn.body.directives.some(
        (directive: AstNode) => isAstNode(directive.value) && OPT_OUT.has(String(directive.value.value))
    );

// The compiler silently skips a function it doesn't take for a component or hook: a component returning a bare
// array, or a hook whose only hook call is `use()`. One that renders or calls a hook must have compiled.
function uncompiled(file: string, compiledLines: ReadonlySet<number>) {
    const program = parser.parse(readFileSync(join(NATIVE_ROOT, file), "utf-8"), {
        plugins: ["typescript", "jsx"],
        sourceType: "module",
    }).program as AstNode;
    return declaredFunctions(program)
        .filter(({ name, node }) => {
            if (!COMPONENT_OR_HOOK.test(name) || optsOut(node) || compiledLines.has(node.loc?.start.line ?? -1)) {
                return false;
            }
            let reactive = false;
            walk(node.body, (inner) => {
                reactive ||=
                    inner.type === "JSXElement" ||
                    inner.type === "JSXFragment" ||
                    (inner.type === "CallExpression" && HOOK_CALL.test(calleeName(inner) ?? ""));
            });
            return reactive;
        })
        .map(({ name, node }) => `${file}:${node.loc?.start.line ?? "?"} ${name}`);
}

// For each call to `callee`, whether it sits on the cache-miss branch of an `if ($[n] !== dep)` block.
function cachedCalls(file: string, callee: string) {
    events = [];
    const ast = babel.transformFileSync(join(NATIVE_ROOT, file), { ...options, ast: true })?.ast;
    const cached: boolean[] = [];
    walk(ast, (node, ancestors) => {
        if (node.type !== "CallExpression" || !isAstNode(node.callee) || node.callee.type !== "Identifier") {
            return;
        }
        if (node.callee.name !== callee) {
            return;
        }
        cached.push(
            ancestors.some(
                (ancestor, index) =>
                    ancestor.type === "IfStatement" &&
                    ancestors[index + 1] === ancestor.consequent &&
                    JSON.stringify(ancestor.test).includes('"name":"$"')
            )
        );
    });
    return cached;
}

interface MetroTransformer {
    transform: (input: {
        filename: string;
        options: Record<string, unknown>;
        plugins: [];
        src: string;
    }) => { ast: { program: { body: unknown[] } } } | Promise<{ ast: { program: { body: unknown[] } } }>;
}

// Expo CLI turns `experiments.reactCompiler` into Metro's `reactCompiler` transform option, and the babel
// options above assume it is on. Run the real chain so a dropped flag or a changed handoff fails here.
async function metroCompiles() {
    const { getConfig } = createRequire(nativeRequire.resolve("expo/package.json"))("@expo/config") as {
        getConfig: (
            root: string,
            configOptions: { skipSDKVersionRequirement: boolean }
        ) => {
            exp: { experiments?: { reactCompiler?: boolean } };
        };
    };
    const { exp } = getConfig(NATIVE_ROOT, { skipSDKVersionRequirement: true });
    const metroConfig = (await nativeRequire("./metro.config.cjs")) as {
        transformer: { babelTransformerPath: string };
    };
    const metro = nativeRequire(metroConfig.transformer.babelTransformerPath) as MetroTransformer;
    const filename = join(NATIVE_ROOT, "src/app/_layout.tsx");
    const { ast } = await metro.transform({
        filename,
        options: {
            customTransformOptions: { reactCompiler: exp.experiments?.reactCompiler ? "true" : undefined },
            dev: false,
            enableBabelRCLookup: false,
            experimentalImportSupport: false,
            hot: false,
            platform: "ios",
            projectRoot: NATIVE_ROOT,
            type: "module",
        },
        plugins: [],
        src: readFileSync(filename, "utf-8"),
    });
    return JSON.stringify(ast.program.body).includes("react/compiler-runtime");
}

const files = readdirSync(join(NATIVE_ROOT, "src"), { encoding: "utf-8", recursive: true })
    .filter((file) => SOURCE.test(file) && !NOT_SHIPPED.test(file))
    .map((file) => join("src", file))
    .sort();

const failures: string[] = [];
if (!(await metroCompiles())) {
    failures.push("Metro's transformer did not run the React Compiler with this app's Expo config.");
}

let compiled = 0;
const bailouts: string[] = [];
const skipped: string[] = [];
for (const file of files) {
    events = [];
    babel.transformFileSync(join(NATIVE_ROOT, file), options);
    const compiledLines = new Set<number>();
    for (const event of events) {
        if (BAILOUT_KINDS.has(event.kind)) {
            const {
                category = event.kind,
                loc = event.loc,
                reason = event.reason ?? event.data,
            } = event.detail?.options ?? {};
            bailouts.push(`${file}:${loc?.start?.line ?? "?"} ${category}: ${reason}`);
        } else if (event.kind === "CompileSuccess") {
            compiled += 1;
            compiledLines.add(event.fnLoc?.start?.line ?? -1);
        }
    }
    skipped.push(...uncompiled(file, compiledLines));
}

// An Expo or compiler upgrade that stops passing the logger through would otherwise look like a clean run.
if (compiled === 0) {
    failures.push("The React Compiler reported nothing, so this check is not reaching it.");
}
if (bailouts.length > 0) {
    failures.push(`The React Compiler skips these, so they ship unmemoized:\n${bailouts.join("\n")}`);
}
if (skipped.length > 0) {
    failures.push(
        `The React Compiler passed over these components and hooks without a diagnostic:\n${skipped.join("\n")}`
    );
}
for (const [file, callees] of Object.entries(CACHED_CALLS)) {
    for (const [callee, count] of Object.entries(callees)) {
        const cached = cachedCalls(file, callee);
        if (cached.length !== count || cached.includes(false)) {
            failures.push(`${file}: expected ${count} cached ${callee}() calls, got [${cached.join(", ")}]`);
        }
    }
}

if (failures.length > 0) {
    console.error(failures.join("\n\n"));
    process.exit(1);
}
console.log(`The React Compiler compiled all ${compiled} components and hooks in ${files.length} files.`);
