// oxlint-disable unicorn/prefer-code-point -- reading single units is what makes this fast
const QUOTE = 34;
const COMMA = 44;
const LF = 10;
const CR = 13;
const BOM = 0xfe_ff;

/** The control: the same reader in TypeScript, slicing whole runs instead of appending one character at a time. */
export function parseCsv(source: string): string[][] {
    const { length } = source;
    const rows: string[][] = [];
    let row: string[] = [];
    let filled = false;
    let field = "";
    let at = source.charCodeAt(0) === BOM ? 1 : 0;

    const endRow = () => {
        filled ||= field !== "";
        row.push(field);
        field = "";
        if (filled) {
            rows.push(row);
        }
        row = [];
        filled = false;
    };

    while (at < length) {
        const code = source.charCodeAt(at);
        if (code === QUOTE && field === "") {
            at += 1;
            for (;;) {
                const close = source.indexOf('"', at);
                if (close === -1) {
                    field += source.slice(at);
                    at = length;
                    break;
                }
                field += source.slice(at, close);
                at = close + 1;
                if (source.charCodeAt(at) !== QUOTE) {
                    break;
                }
                field += '"';
                at += 1;
            }
        } else if (code === COMMA) {
            filled ||= field !== "";
            row.push(field);
            field = "";
            at += 1;
        } else if (code === LF || code === CR) {
            endRow();
            at += code === CR && source.charCodeAt(at + 1) === LF ? 2 : 1;
        } else {
            const start = at;
            let next = code;
            do {
                at += 1;
                next = source.charCodeAt(at);
            } while (at < length && next !== COMMA && next !== LF && next !== CR);
            field = field === "" ? source.slice(start, at) : field + source.slice(start, at);
        }
    }

    if (field !== "" || row.length > 0) {
        endRow();
    }
    return rows;
}
