import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

// Raise a limit on purpose when a change earns it; keep about 5% headroom over the measured size.
// A route's closure is what a signed-in visitor downloads before the page works: the entry plus its route chunks.
// Slack of 150 KB, 16 chunks and 5 KB of CSS while both kits ship: the last UI SDK pull request removes it.
const BUDGETS = [
    { chunks: 77, gzipKb: 544, name: "entry" },
    { chunks: 230, gzipKb: 977, name: "/", routeId: "/_account/_app/" },
    { chunks: 270, gzipKb: 1115, name: "/transactions", routeId: "/_account/_app/transactions" },
];
const CSS_BUDGET_GZIP_KB = 66;

const OUTPUT = resolve(import.meta.dirname, "../.output");
const ASSETS = join(OUTPUT, "public/assets");
// Static `import … from "./x.js"`, `import "./x.js"` and `export … from "./x.js"`, string export names included.
// Only at a statement start (after `;`, `}`, a newline or a comment), so text in a string rarely matches.
// `import("./x.js")` never does.
const STATIC_IMPORT =
    /(?<=^|[;}\n]|\*\/)\s*(?:import|export)\s*(?:[^;\n]*?\bfrom\s*)?["']\.\/(?<chunk>[^"']+\.js)["']/g;

interface StartManifest {
    routes: Record<string, { children?: string[]; preloads?: string[]; scripts?: { attrs: { src?: string } }[] }>;
}

const manifestFile = readdirSync(join(OUTPUT, "server")).find((file) => file.startsWith("_tanstack-start-manifest"));
if (!manifestFile) {
    throw new Error("No TanStack Start manifest in .output/server. Run `vp build` first.");
}
const { tsrStartManifest }: { tsrStartManifest: () => StartManifest } = await import(
    pathToFileURL(join(OUTPUT, "server", manifestFile)).href
);
const { routes } = tsrStartManifest();
const entrySrc = routes.__root__?.scripts?.[0]?.attrs.src;
if (!entrySrc) {
    throw new Error(`${manifestFile} names no client entry script.`);
}
const parents = new Map(
    Object.entries(routes).flatMap(([id, route]) => (route.children ?? []).map((child) => [child, id] as const))
);

const asChunk = (src: string) => src.replace(/^\/assets\//, "");
const visit = (chunk: string, graph: Set<string>, importer = asChunk(entrySrc)) => {
    if (graph.has(chunk)) {
        return;
    }
    if (!existsSync(join(ASSETS, chunk))) {
        throw new Error(`${importer} imports ${chunk}, which is not in .output/public/assets.`);
    }
    graph.add(chunk);
    for (const { groups } of readFileSync(join(ASSETS, chunk), "utf-8").matchAll(STATIC_IMPORT)) {
        if (groups?.chunk) {
            visit(groups.chunk, graph, chunk);
        }
    }
};
const closure = (routeId?: string) => {
    const graph = new Set<string>();
    visit(asChunk(entrySrc), graph);
    for (let id = routeId; id !== undefined; id = parents.get(id)) {
        const route = routes[id];
        if (!route) {
            throw new Error(`${manifestFile} has no route ${id}.`);
        }
        for (const src of route.preloads ?? []) {
            if (src.endsWith(".js")) {
                visit(asChunk(src), graph);
            }
        }
    }
    return graph;
};

const gzipCache = new Map<string, number>();
const gzipBytes = (file: string) => {
    const bytes = gzipCache.get(file) ?? gzipSync(readFileSync(join(ASSETS, file)), { level: 9 }).length;
    gzipCache.set(file, bytes);
    return bytes;
};
const kb = (bytes: number) => Math.round(bytes / 102.4) / 10;
const totalKb = (files: Iterable<string>) => kb([...files].reduce((sum, file) => sum + gzipBytes(file), 0));

// The shader must be deferred on every route, even when it fits under that route's size limit.
// A uniform survives minification and chunk renames, unlike the renderer's module name.
const initial = closure();
for (const route of Object.values(routes)) {
    for (const src of route.preloads ?? []) {
        if (src.endsWith(".js")) {
            visit(asChunk(src), initial);
        }
    }
}
for (const file of initial) {
    if (readFileSync(join(ASSETS, file), "utf-8").includes("uFrostPass")) {
        throw new Error(`Liquid glass is in an initial route preload (${file}). Keep it behind the idle import.`);
    }
}

const entry = closure();
console.log(`Entry ${entrySrc}, largest chunks:`);
for (const chunk of [...entry].toSorted((a, b) => gzipBytes(b) - gzipBytes(a)).slice(0, 8)) {
    console.log(`  ${kb(gzipBytes(chunk)).toFixed(1).padStart(7)} KB  ${chunk}`);
}

const rows = BUDGETS.map(({ chunks, gzipKb, name, routeId }) => {
    const graph = routeId ? closure(routeId) : entry;
    return { budgetChunks: chunks, budgetKb: gzipKb, chunks: graph.size, js: name, kbGz: totalKb(graph) };
});
const cssKb = totalKb(readdirSync(ASSETS).filter((file) => file.endsWith(".css")));
const over = [
    ...rows.filter((row) => row.kbGz > row.budgetKb || row.chunks > row.budgetChunks).map((row) => row.js),
    ...(cssKb > CSS_BUDGET_GZIP_KB ? ["css"] : []),
];
console.table([...rows, { budgetChunks: "", budgetKb: CSS_BUDGET_GZIP_KB, chunks: "", js: "css (all)", kbGz: cssKb }]);

if (over.length > 0) {
    console.error(`Over budget: ${over.join(", ")}. Shrink it, or raise the budget in ${import.meta.filename}.`);
    process.exitCode = 1;
}
