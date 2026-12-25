// See README.md. `<rows>` reports the warm minimum, `<rows> <reader>` one cold call.
import { writeFileSync } from "node:fs";

import { parseCsv } from "../../../packages/money/src/csv-read";
import { parseCsv as parseTuned } from "./csv-tuned";

const NAMES = [
    "Netflix.com 8841",
    "SQ *Café Olé",
    "Farmatodo C.A.",
    "Mercadona, S.A.",
    'Panadería "La Flor"',
    "Spotify AB",
];
const quote = (cell: string) => (/[",]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);

const [size = "5000", only = "all", dump] = process.argv.slice(2);
const rowCount = Number(size);
const csv = [
    "Date,Description,Amount,Currency,Category",
    ...Array.from({ length: rowCount }, (_, index) => {
        const day = String((index % 28) + 1).padStart(2, "0");
        const name = quote(NAMES[index % NAMES.length] ?? "");
        return `${day}/03/2026,${name},-${((index * 7919) % 30_000) / 100},USD,Food`;
    }),
].join("\n");

type Reader = (text: string) => string[][] | number;

const cpuMs = (read: Reader) => {
    const before = process.cpuUsage();
    read(csv);
    const { system, user } = process.cpuUsage(before);
    return (system + user) / 1000;
};

const readers = new Map<string, Reader>([
    ["current", parseCsv],
    ["tuned", parseTuned],
]);
// `--jitless` stands in for Hermes; like Hermes it has no WebAssembly.
if (typeof WebAssembly !== "undefined" && (only === "all" || only.startsWith("wasm"))) {
    const wasm = await import("./csv-wasm");
    readers.set("wasm", wasm.parseCsv);
    readers.set("wasm, no strings back", wasm.countRows);
}

if (dump !== undefined) {
    writeFileSync(dump, csv);
}
if (only === "all") {
    const best = new Map([...readers.keys()].map((name) => [name, Number.POSITIVE_INFINITY]));
    const deadline = performance.now() + 5000;
    for (let round = 0; round < 10 || (round < 200 && performance.now() < deadline); round += 1) {
        for (const [name, read] of readers) {
            best.set(name, Math.min(best.get(name) ?? 0, cpuMs(read)));
        }
    }
    for (const [name, ms] of best) {
        console.log(`${name.padEnd(24)} ${ms.toFixed(2)} ms`);
    }
} else {
    const read = readers.get(only);
    if (!read) {
        throw new Error(`Readers: ${[...readers.keys()].join(", ")}`);
    }
    console.log(cpuMs(read).toFixed(1));
}
