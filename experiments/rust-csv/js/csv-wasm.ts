import { readFileSync } from "node:fs";

interface CsvExports extends WebAssembly.Exports {
    input_alloc: (units: number) => number;
    memory: WebAssembly.Memory;
    parse: (input: number, units: number) => number;
    view_free: (view: number) => void;
}

const module = new WebAssembly.Module(readFileSync(new URL("csv.wasm", import.meta.url)));
// SAFETY: src/abi.rs exports exactly these names and types.
const wasm = new WebAssembly.Instance(module).exports as CsvExports;

const CHUNK = 0x20_00;

// TextDecoder would turn a lone surrogate into U+FFFD.
function textOf(units: Uint16Array): string {
    let text = "";
    for (let index = 0; index < units.length; index += CHUNK) {
        // oxlint-disable-next-line unicorn/prefer-code-point, anti-slop/no-reflect-apply -- spreading into fromCodePoint makes the whole read 4x slower
        text += Reflect.apply(String.fromCharCode, null, units.subarray(index, index + CHUNK));
    }
    return text;
}

function parseInWasm(source: string): number {
    const input = wasm.input_alloc(source.length);
    const units = new Uint16Array(wasm.memory.buffer, input, source.length);
    for (let index = 0; index < source.length; index += 1) {
        // oxlint-disable-next-line unicorn/prefer-code-point -- a code point above U+FFFF does not fit one unit
        units[index] = source.charCodeAt(index);
    }
    return wasm.parse(input, source.length);
}

/** The crossing and the parse, without building any JS strings: what a caller that stayed in Rust would pay. */
export function countRows(source: string): number {
    const view = parseInWasm(source);
    const rows = new Uint32Array(wasm.memory.buffer, view, 6)[5] ?? 0;
    wasm.view_free(view);
    return rows;
}

export function parseCsv(source: string): string[][] {
    const view = parseInWasm(source);
    const { buffer } = wasm.memory;
    const [textAt = 0, textLength = 0, cellsAt = 0, cells = 0, rowsAt = 0, rowCount = 0] = new Uint32Array(
        buffer,
        view,
        6
    );
    const text = textOf(new Uint16Array(buffer, textAt, textLength));
    const cellEnds = new Uint32Array(buffer, cellsAt, cells);
    const rows: string[][] = [];
    let cell = 0;
    let start = 0;
    for (const rowEnd of new Uint32Array(buffer, rowsAt, rowCount)) {
        const row: string[] = [];
        for (; cell < rowEnd; cell += 1) {
            const end = cellEnds[cell] ?? start;
            row.push(text.slice(start, end));
            start = end;
        }
        rows.push(row);
    }
    wasm.view_free(view);
    return rows;
}
