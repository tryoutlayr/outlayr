import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
// readTuCajaExport accounts for every row and keeps written amounts, days, directions and newest-first order.
// It links categories by side and accounts by title, resolves currencies and drops notes that repeat the category.
// Each law states its limits.
import * as fc from "fast-check";
import { strToU8, zipSync } from "fflate";
import { describe } from "vite-plus/test";

import { readTuCajaExport } from "./tu-caja";
import type { TuCajaReading } from "./tu-caja";

type DayKind = "iso" | "dmy" | "serial" | "compact" | "badCal" | "blank";

interface RowSpec {
    state: number;
    tipo: number;
    whole: number;
    frac: number;
    dayKind: DayKind;
    year: number;
    month: number;
    day: number;
    account: number;
}

interface Spec {
    rows: RowSpec[];
}

interface AmountRow {
    frac: number;
    kind: "number" | "text";
    whole: number;
}

interface AmountHistory {
    account: string;
    rows: AmountRow[];
}

type Cell = string | number;

const NAMESPACES =
    'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEADER = ["Nombre", "Monto", "Fecha", "Categoría", "Tipo", "Cuenta", "Estado"] as const;
const ACCOUNTS = ["Banesco", "Payoneer", "Ahorros ñandú", "Efectivo"] as const;
const DAYS_BEFORE_UNIX_EPOCH = Date.UTC(1899, 11, 30);
const DAY_MS = 86_400_000;
const COMPACT_DATE_WORD = 20_261_203;

function columnName(index: number): string {
    return String.fromCodePoint(65 + index);
}

function escapeXml(text: string): string {
    return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function cellXml(reference: string, value: Cell): string {
    if (typeof value === "number") {
        return `<c r="${reference}"><v>${value}</v></c>`;
    }
    return `<c r="${reference}" t="inlineStr"><is><t>${escapeXml(value)}</t></is></c>`;
}

function xlsx(rows: readonly (readonly Cell[])[]): Uint8Array {
    const sheetData = rows
        .map((cells, index) => {
            const body = cells.map((value, column) => cellXml(`${columnName(column)}${index + 1}`, value)).join("");
            return `<row r="${index + 1}">${body}</row>`;
        })
        .join("");
    return zipSync({
        "xl/_rels/workbook.xml.rels": strToU8(
            `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`
        ),
        "xl/workbook.xml": strToU8(
            `<?xml version="1.0" encoding="UTF-8"?><workbook ${NAMESPACES}><sheets><sheet name="T" sheetId="1" r:id="rId1"/></sheets></workbook>`
        ),
        "xl/worksheets/sheet1.xml": strToU8(
            `<?xml version="1.0" encoding="UTF-8"?><worksheet ${NAMESPACES}><sheetData>${sheetData}</sheetData></worksheet>`
        ),
    });
}

const ANCHOR: RowSpec = {
    account: 0,
    day: 3,
    dayKind: "iso",
    frac: 50,
    month: 12,
    state: 1,
    tipo: 1,
    whole: 0,
    year: 2026,
};

function pad(value: number): string {
    return String(value).padStart(2, "0");
}

function validDay(year: number, month: number, day: number): string | null {
    const date = new Date(Date.UTC(year, month - 1, day));
    const sameDate = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    return sameDate ? `${year}-${pad(month)}-${pad(day)}` : null;
}

function groupedText(row: { frac: number; whole: number }): string {
    const whole = String(row.whole).replaceAll(/\B(?=(\d{3})+(?!\d))/g, ".");
    return row.frac === 0 ? whole : `${whole},${pad(row.frac)}`;
}

function dayCell(row: RowSpec): Cell {
    if (row.dayKind === "blank") {
        return "";
    }
    if (row.dayKind === "iso") {
        return `${row.year}-${pad(row.month)}-${pad(row.day)}`;
    }
    if (row.dayKind === "dmy") {
        return `${row.day}/${row.month}/${row.year}`;
    }
    if (row.dayKind === "compact") {
        return COMPACT_DATE_WORD;
    }
    if (row.dayKind === "badCal") {
        return `${row.year}-02-30`;
    }
    return Math.round((Date.parse(`${serialTarget(row)}T00:00:00Z`) - DAYS_BEFORE_UNIX_EPOCH) / DAY_MS);
}

function serialTarget(row: RowSpec): string {
    return validDay(row.year, row.month, row.day) ?? `${row.year}-02-28`;
}

function expectedDay(row: RowSpec): string | null {
    if (row.dayKind === "iso" || row.dayKind === "dmy") {
        return validDay(row.year, row.month, row.day);
    }
    return row.dayKind === "serial" ? serialTarget(row) : null;
}

function tipoWord(row: RowSpec): string {
    if (row.tipo === 0) {
        return "Otro";
    }
    return row.tipo % 2 === 1 ? "Gasto" : "Ingreso";
}

function sheetOf(spec: Spec): Uint8Array {
    const rows: (readonly Cell[])[] = [HEADER];
    for (const row of [ANCHOR, ...spec.rows]) {
        const title = ACCOUNTS[row.account] ?? "Efectivo";
        rows.push([
            "nota",
            groupedText(row),
            dayCell(row),
            "Varios",
            tipoWord(row),
            title,
            row.state === 0 ? "pendiente" : "completed",
        ]);
    }
    return xlsx(rows);
}

function amountCell(row: AmountRow): Cell {
    return row.kind === "number" ? row.whole + row.frac / 100 : groupedText(row);
}

function amountSheetOf(history: AmountHistory): Uint8Array {
    const rows: (readonly Cell[])[] = [HEADER];
    for (const row of history.rows) {
        rows.push(["nota", amountCell(row), "2026-12-03", "Varios", "Gasto", history.account, "completed"]);
    }
    return xlsx(rows);
}

function amountCents(row: AmountRow): number {
    return row.whole * 100 + row.frac;
}

interface ModelRow {
    cents: number;
    day: string | null;
    income: boolean;
    readable: boolean;
    row: number;
    title: string;
}

function modelOf(spec: Spec): ModelRow[] {
    return [ANCHOR, ...spec.rows].map((row, index) => {
        const cents = row.whole * 100 + row.frac;
        const day = expectedDay(row);
        return {
            cents,
            day,
            income: row.tipo !== 0 && row.tipo % 2 === 0,
            readable: row.state !== 0 && row.tipo !== 0 && cents !== 0 && day != null,
            row: index,
            title: ACCOUNTS[row.account] ?? "Efectivo",
        };
    });
}

interface ReadEntry {
    cents: number;
    day: string;
    income: boolean;
    row: number;
    title: string | null;
}

interface Reading {
    entries: ReadEntry[];
    unread: number;
}

function readingOf(observations: readonly { checkpoint: string; value: unknown }[]): Reading | null {
    const found = observations.find((entry) => entry.checkpoint === "reading")?.value;
    return found == null ? null : (found as Reading);
}

function readSheet(bytes: Uint8Array): Reading {
    const result = readTuCajaExport(bytes, "USD");
    if (!result.ok) {
        throw new Error(result.error.kind);
    }
    const { snapshot } = result.reading;
    const titles = new Map(snapshot.accounts.map((account) => [account.uid, account.title]));
    return {
        entries: snapshot.entries.map((entry) => ({
            cents: Math.round(entry.amount * 100),
            day: entry.day,
            income: entry.income,
            row: Number(entry.uid.split(":").at(-1)),
            title: entry.accountUid == null ? null : (titles.get(entry.accountUid) ?? null),
        })),
        unread: snapshot.unreadRowCount,
    };
}

function observeSheet(bytes: Uint8Array, observe: (checkpoint: string, value: unknown) => void): Reading | null {
    let reading: Reading;
    try {
        reading = readSheet(bytes);
    } catch (error) {
        observe("error", String(error));
        return null;
    }
    observe("reading", reading);
    return reading;
}

const rowFields = {
    account: fc.integer({ min: 0, max: ACCOUNTS.length - 1 }),
    day: fc.integer({ min: 1, max: 31 }),
    dayKind: fc.constantFrom<DayKind>("iso", "dmy", "serial", "compact", "badCal"),
    frac: fc.constantFrom(0, 0, 25, 50, 99),
    month: fc.integer({ min: 1, max: 12 }),
    state: fc.integer({ min: 0, max: 9 }),
    tipo: fc.integer({ min: 0, max: 9 }),
    whole: fc.oneof(fc.constantFrom(0, 1, 12, 999, 1000, 1500, 2000, 12_500), fc.integer({ min: 0, max: 20_000 })),
    year: fc.integer({ min: 2020, max: 2030 }),
};

const specArbitrary = fc.record({ rows: fc.array(fc.record(rowFields), { maxLength: 8 }) });
const rowWithUnreadableDay = fc.record({
    ...rowFields,
    dayKind: fc.oneof(rowFields.dayKind, fc.constant("blank" as const)),
});

const goodRow = (overrides: Partial<RowSpec> = {}): RowSpec => ({ ...ANCHOR, whole: 10, ...overrides });

const STATES = [
    "grouped amount",
    "compact day",
    "unread row",
    "serial day",
    "day first",
    "zero amount",
    "unknown type",
] as const;

const CONSTRUCTED = [
    {
        build: (): Spec => ({
            rows: [
                goodRow({ dayKind: "dmy", day: 29, month: 2, year: 2024, tipo: 2, account: 1 }),
                goodRow({ dayKind: "dmy", day: 29, month: 2, year: 2023 }),
                goodRow({ whole: 0, frac: 0 }),
                goodRow({ tipo: 0 }),
                goodRow({ day: 1, month: 1, year: 2030 }),
            ],
        }),
        enters: ["day first", "zero amount", "unknown type"],
        name: "a leap day and three independently unread rows before a valid row",
    },
    {
        build: (): Spec => ({ rows: [goodRow({ frac: 0, whole: 1500 })] }),
        enters: ["grouped amount"],
        name: "a grouped amount in a comma file",
    },
    {
        build: (): Spec => ({ rows: [goodRow({ dayKind: "compact" })] }),
        enters: ["compact day"],
        name: "a compact date word",
    },
    {
        build: (): Spec => ({
            rows: [goodRow({ dayKind: "serial", day: 15, month: 3, year: 2025 }), goodRow({ state: 0 })],
        }),
        enters: ["serial day", "unread row"],
        name: "a serial date and a pending row",
    },
] as const;

const histories = {
    arbitrary: specArbitrary,
    constructed: CONSTRUCTED,
    fixedSeeds: [1],
    runs: 80,
    states: STATES,
};

const AMOUNT_STATES = ["all-numeric amounts", "mixed amounts", "grouping-looking numeric", "no account title"] as const;

const wholeAmount = fc.integer({ min: 1, max: 20_000 });
const numeric = fc.record({
    frac: fc.integer({ min: 0, max: 99 }),
    kind: fc.constant("number" as const),
    whole: wholeAmount,
});
const decimal = fc.record({
    frac: fc.integer({ min: 1, max: 99 }),
    kind: fc.constant("text" as const),
    whole: wholeAmount,
});
const integerText = fc.record({ frac: fc.constant(0), kind: fc.constant("text" as const), whole: wholeAmount });

// An integer text cell needs another text cell to establish the comma locale.
const amountHistories = {
    arbitrary: fc.record({
        account: fc.constantFrom<string>(ACCOUNTS[0], ""),
        rows: fc.oneof(
            fc.array(fc.oneof(numeric, decimal), { maxLength: 6 }),
            fc.tuple(numeric, decimal, integerText, numeric)
        ),
    }),
    constructed: [
        {
            build: (): AmountHistory => ({
                account: ACCOUNTS[0],
                rows: [
                    { frac: 50, kind: "number", whole: 1500 },
                    { frac: 0, kind: "number", whole: 12 },
                ],
            }),
            enters: ["all-numeric amounts"],
            name: "an all-numeric amount column",
        },
        {
            build: (): AmountHistory => ({
                account: ACCOUNTS[0],
                rows: [
                    { frac: 50, kind: "number", whole: 1 },
                    { frac: 50, kind: "text", whole: 1500 },
                ],
            }),
            enters: ["mixed amounts", "grouping-looking numeric"],
            name: "a numeric cell beside comma-locale text",
        },
        {
            build: (): AmountHistory => ({
                account: "",
                rows: [
                    { frac: 50, kind: "number", whole: 1 },
                    { frac: 50, kind: "text", whole: 1500 },
                    { frac: 0, kind: "text", whole: 1500 },
                    { frac: 1, kind: "number", whole: 12 },
                ],
            }),
            enters: ["mixed amounts", "grouping-looking numeric", "no account title"],
            name: "numeric decimals outnumber the comma beside a grouped integer",
        },
        {
            build: (): AmountHistory => ({
                account: ACCOUNTS[0],
                rows: [
                    { frac: 50, kind: "number", whole: 1 },
                    { frac: 0, kind: "number", whole: 1500 },
                    { frac: 25, kind: "number", whole: 12 },
                ],
            }),
            enters: ["all-numeric amounts", "grouping-looking numeric"],
            name: "numeric values that look like grouping read as text",
        },
    ],
    fixedSeeds: [1],
    runs: 80,
    states: AMOUNT_STATES,
};

function drive(spec: Spec, observe: (checkpoint: string, value: unknown) => void): void {
    const reading = observeSheet(sheetOf(spec), observe);
    if (reading == null) {
        return;
    }
    if (spec.rows.some((row) => row.dayKind === "dmy" && expectedDay(row) != null)) {
        observe("reach", "day first");
    }
    if (spec.rows.some((row) => row.whole === 0 && row.frac === 0)) {
        observe("reach", "zero amount");
    }
    if (spec.rows.some((row) => row.tipo === 0)) {
        observe("reach", "unknown type");
    }
    if (spec.rows.some((row) => row.dayKind === "blank")) {
        observe("reach", "blank day");
    }
    if (spec.rows.some((row) => row.dayKind === "compact")) {
        observe("reach", "compact day");
    }
    if (spec.rows.some((row) => row.dayKind === "serial")) {
        observe("reach", "serial day");
    }
    if (spec.rows.some((row) => row.frac === 0 && row.whole >= 1000)) {
        observe("reach", "grouped amount");
    }
    if (reading.unread > 0) {
        observe("reach", "unread row");
    }
}

function driveAmounts(history: AmountHistory, observe: (checkpoint: string, value: unknown) => void): void {
    if (observeSheet(amountSheetOf(history), observe) == null) {
        return;
    }
    if (history.account === "" && history.rows.length > 0) {
        observe("reach", "no account title");
    }
    if (history.rows.length > 0 && history.rows.every((row) => row.kind === "number")) {
        observe("reach", "all-numeric amounts");
    }
    if (history.rows.some((row) => row.kind === "number") && history.rows.some((row) => row.kind === "text")) {
        observe("reach", "mixed amounts");
    }
    if (history.rows.some((row) => row.kind === "number" && (row.frac !== 0 || row.whole >= 1000))) {
        observe("reach", "grouping-looking numeric");
    }
}

const corruptReading =
    (change: (reading: Reading) => Reading) => (trace: readonly { checkpoint: string; value: unknown }[]) =>
        trace.map((observation) =>
            observation.checkpoint === "reading"
                ? { ...observation, value: change(observation.value as Reading) }
                : observation
        );

interface DetailRow {
    account: string | string[];
    category: string;
    day: string;
    income: boolean;
    name: string;
    pending: boolean;
}

interface DetailHistory {
    fallback: string;
    rows: DetailRow[];
}

const CURRENCY_TERMS = {
    COP: ["COP", "Bancolombia", "Nequi", "Daviplata", "Davivienda", "Pesos"],
    EUR: ["EUR", "Euro", "Euros"],
    USD: [
        "Payoneer",
        "Zelle",
        "PayPal",
        "USD",
        "Dólar",
        "dólares",
        "Divisas",
        "Zinli",
        "Wally",
        "AirTM",
        "Wise",
        "BofA",
        "Chase",
        "Mercury",
    ],
    USDC: ["USDC"],
    USDT: ["Binance", "USDT"],
    VES: [
        "Banesco",
        "Mercantil",
        "Provincial",
        "BDV",
        "Venezuela",
        "BNC",
        "Bancamiga",
        "Bicentenario",
        "Bancaribe",
        "Exterior",
        "Tesoro",
        "Banplus",
        "Sofitasa",
        "BFC",
        "Plaza",
        "Caroní",
        "Pago Móvil",
        "PagoMóvil",
        "Bs",
        "Bolívares",
        "VES",
    ],
};
const spanishTitles = fc.constantFrom<string>(
    "",
    "   ",
    "Comida",
    " comida ",
    " Cómida ",
    "COMIDA",
    "Comidas",
    "Comida fuera",
    "Café",
    "cafe",
    " Café con leche ",
    "Comisión",
    "Alimentación",
    "Salario",
    "Transferencia",
    "Otros Gastos"
);
const currencyTerms = Object.values(CURRENCY_TERMS)
    .flat()
    .flatMap((term) => {
        const plain = term.normalize("NFD").replaceAll(/\p{M}/gu, "");
        return [...new Set([term, plain, plain.toLowerCase()])];
    });
const accountTitles = fc.constantFrom<string>(
    ...currencyTerms,
    "",
    "   ",
    "Efectivo",
    "Ahorros ñandú",
    " Banesco ",
    "Bánesco",
    "Banesco $",
    "Efectivo dólares",
    "Cuenta Bancolombia",
    "mi PAGO móvil hoy",
    "Zelle Banesco",
    "PayPal Zinli",
    "USDT/USDC",
    "Eurozona",
    "MiZelle",
    "Pago no Movil",
    "Cuenta Bs 2"
);
const MAX_DETAILS = 18;
const detailHistories = {
    arbitrary: fc.record({
        fallback: fc.constantFrom<string>("USD", "VES", "EUR", "COP", "GBP"),
        rows: fc.array(
            fc.record({
                account: fc.oneof(
                    accountTitles,
                    fc.array(fc.constantFrom(...currencyTerms), { minLength: 2, maxLength: 3 })
                ),
                category: spanishTitles,
                day: fc.constantFrom<string>("2024-02-29", "2026-12-03", "2026-12-31", "2027-01-01"),
                income: fc.boolean(),
                name: spanishTitles,
                pending: fc.constantFrom(false, false, false, true),
            }),
            { maxLength: MAX_DETAILS }
        ),
    }),
    fixedSeeds: [1],
    runs: 80,
};

function startingWith(...prefix: Partial<DetailRow>[]) {
    const rows = prefix.map((row) => ({
        account: "Banesco",
        category: "Comida",
        day: "2026-12-03",
        income: false,
        name: "Café",
        pending: false,
        ...row,
    }));
    return (base: DetailHistory): DetailHistory => ({
        ...base,
        rows: [...rows, ...base.rows].slice(0, MAX_DETAILS),
    });
}

function resolveDetails(history: DetailHistory) {
    const rows = history.rows.map((row) => ({
        ...row,
        account: Array.isArray(row.account) ? row.account.join("/") : row.account,
    }));
    return { fallback: history.fallback, rows, read: rows.filter((row) => !row.pending) };
}

type DetailPlan = ReturnType<typeof resolveDetails>;

function driveDetails(project: (reading: TuCajaReading) => unknown) {
    return ({ rows, fallback }: DetailPlan, observe: (checkpoint: string, value: unknown) => void) => {
        const cells = rows.map((row) => [
            row.name,
            10,
            row.day,
            row.category,
            row.income ? "Ingreso" : "Gasto",
            row.account,
            row.pending ? "pendiente" : "completed",
        ]);
        const bytes = xlsx([HEADER, ...cells]);
        let value: unknown;
        try {
            const result = readTuCajaExport(bytes, fallback);
            if (!result.ok) {
                observe("error", result.error.kind);
                return;
            }
            value = project(result.reading);
        } catch (error) {
            observe("error", String(error));
            return;
        }
        observe("reading", value);
    };
}

function checkDetails(law: string) {
    return (_: DetailPlan, observations: readonly { checkpoint: string; value: unknown }[], expected: unknown) => {
        const [reading] = observations;
        if (reading?.checkpoint !== "reading") {
            return violation("reading", String(reading?.value), law);
        }
        return differs("reading", law, reading.value, expected) ?? pass;
    };
}

const spelling = new Intl.Collator("en", { sensitivity: "base" });

function sameTitle(a: string, b: string): boolean {
    return spelling.compare(a.trim(), b.trim()) === 0;
}

function categoriesOf({ read }: DetailPlan) {
    const firstRows = read.map((row) =>
        row.category.trim() === ""
            ? null
            : read.find((other) => other.income === row.income && sameTitle(row.category, other.category))
    );
    return {
        count: new Set(firstRows.filter(Boolean)).size,
        links: firstRows.map((row) => (row ? { income: row.income, title: row.category.trim() } : null)),
    };
}

function categoryLinks({ snapshot }: TuCajaReading) {
    const categories = new Map(snapshot.categories.map(({ uid, income, title }) => [uid, { income, title }]));
    return {
        count: snapshot.categories.length,
        links: snapshot.entries.map(({ categoryUid }) => (categoryUid === null ? null : categories.get(categoryUid))),
    };
}

function currencyMatches(title: string) {
    const words = title.match(/[\p{L}\p{N}]+/gu) ?? [];
    return Object.entries(CURRENCY_TERMS).flatMap(([currency, terms]) => {
        const hits = terms.filter((term) => {
            const { length } = term.split(" ");
            return words.some((_, start) => sameTitle(words.slice(start, start + length).join(" "), term));
        });
        return hits.length ? [{ currency, hits }] : [];
    });
}

function currencyHistories() {
    const batches = [];
    const pairsPerSheet = Math.floor(MAX_DETAILS / 2);
    for (let i = 0; i < currencyTerms.length; i += pairsPerSheet) {
        const terms = currencyTerms.slice(i, i + pairsPerSheet);
        const rows = terms.flatMap((term) => [
            { account: term },
            { account: [term, currencyMatches(term)[0]?.currency === "USD" ? "Banesco" : "Zelle"] },
        ]);
        batches.push({
            build: startingWith(...rows),
            enters: ["single currency", "ambiguous"],
            name: `single and conflicting terms from ${terms[0]} to ${terms.at(-1)}`,
        });
    }
    return batches;
}

function accountsOf({ read, fallback }: DetailPlan) {
    const titles = read.map((row) => row.account.trim());
    const accounts = new Set(titles.filter(Boolean));
    const entries = titles.map((title) => {
        const matches = currencyMatches(title);
        const guess = matches.length === 1 ? matches[0]?.currency : null;
        const currency = guess ?? fallback;
        return { account: title ? { currency, guess, title } : null, currency };
    });
    return { count: accounts.size, defaultCurrency: fallback, entries, guesses: accounts.size };
}

function accountLinks({ snapshot, currencyGuesses }: TuCajaReading) {
    const accounts = new Map(
        snapshot.accounts.map(({ uid, currency, title }) => [uid, { currency, guess: currencyGuesses[uid], title }])
    );
    return {
        count: snapshot.accounts.length,
        defaultCurrency: snapshot.defaultCurrency,
        entries: snapshot.entries.map(({ accountUid, currency }) => ({
            account: accountUid === null ? null : accounts.get(accountUid),
            currency,
        })),
        guesses: Object.keys(currencyGuesses).length,
    };
}

function notesOf({ read }: DetailPlan) {
    return read.map(({ category, name }) => (sameTitle(category, name) ? "" : name.trim()));
}

function timestamps({ snapshot }: TuCajaReading) {
    return snapshot.entries.map(({ createdAt, note }) => ({ createdAt, note }));
}

describe("tu caja export oracle", () => {
    oracleProperty({
        calibrations: [
            {
                corrupt: corruptReading((reading) => ({
                    ...reading,
                    entries: reading.entries.slice(1),
                    unread: reading.unread + 1,
                })),
                history: { constructed: "a serial date and a pending row" },
                law: "rows accounted",
                name: "a readable row counted as unread",
            },
            {
                corrupt: corruptReading((reading) => ({ ...reading, unread: reading.unread + 1 })),
                history: { constructed: "a serial date and a pending row" },
                law: "rows accounted",
                name: "one unread row too many",
            },
        ],
        check: (_, observations, model) => {
            const reading = readingOf(observations);
            if (reading == null) {
                return violation("reading", String(observations[0]?.value), "rows accounted");
            }
            // A missing readable row and an extra unread row cancel in the total.
            const rows = model.filter((row) => row.readable).map((row) => row.row);
            return (
                differs(
                    "rows read plus unread, in sheet order",
                    "rows accounted",
                    [reading.entries.map((entry) => entry.row), reading.unread],
                    [rows, model.length - rows.length]
                ) ?? pass
            );
        },
        driver: (spec, observe) => {
            drive(spec, observe);
        },
        histories: {
            ...histories,
            arbitrary: fc.record({ rows: fc.array(rowWithUnreadableDay, { maxLength: 8 }) }),
            states: [...STATES, "blank day"],
            constructed: [
                ...CONSTRUCTED,
                {
                    build: (): Spec => ({ rows: [goodRow({ dayKind: "blank" }), goodRow()] }),
                    enters: ["blank day"],
                    name: "a missing date leaves a data row unread",
                },
            ],
        },
        id: "tu-caja-rows-accounted",
        law: {
            authority:
                "packages/importer/src/types.ts unreadRowCount 'Rows of a source export that could not be read'; packages/importer/src/sources/tu-caja.test.ts:136 (4 unread of 5 rows)",
            limits: "Which rows are readable is the model's own reading of the sheet: pending state, unknown type, a zero amount, an invalid or unreadable day. Blank rows, other sheets and non-Spanish headers are outside.",
            statement:
                "For every sheet, each data row is either an entry, kept in sheet order, or counted once in unreadRowCount, so entries plus unread rows equal the data rows.",
        },
        model: modelOf,
        owns: ["src/sources/tu-caja.ts#readTuCajaExport"],
        resolve: (spec) => spec,
        work: { ratio: 1 },
    });

    oracleProperty({
        calibrations: [
            {
                corrupt: corruptReading((reading) => ({
                    ...reading,
                    entries: reading.entries.map((entry) => ({ ...entry, cents: entry.cents + 1 })),
                })),
                history: { constructed: "a serial date and a pending row" },
                law: "amounts as written",
                name: "every amount one cent over",
            },
        ],
        check: (_, observations, model) => {
            const reading = readingOf(observations);
            if (reading == null) {
                return violation("reading", String(observations[0]?.value), "amounts as written");
            }
            const got = reading.entries.map((entry) => [entry.row, entry.cents]);
            const want = reading.entries.map((entry) => [entry.row, model[entry.row]?.cents]);
            return differs("amount of each read row in cents", "amounts as written", got, want) ?? pass;
        },
        driver: (spec, observe) => {
            drive(spec, observe);
        },
        histories,
        id: "tu-caja-amounts-as-written",
        law: {
            authority:
                "packages/importer/src/sources/tu-caja.test.ts:158 (a text amount '1.234,56' in a comma file reads as 1234.56); packages/money/src/csv-read.ts detectDecimalSeparator and parseCsvAmount (the file's decimal separator decides how an amount reads); Decision by Daniel (GitHub danestves), 2026-12-04, design answer Q2: a comma-locale text amount '1.500' reads as 1500, while a numeric cell keeps the dot decimal its XML stores",
            limits: "Amounts are text cells with '.' grouping and ',' decimals, and the first row always carries a decimal comma so the file's separator is detected. Numeric cells (whose XML dot decimal is the true value) and other locales are outside.",
            statement:
                "For every sheet whose text amounts are written with '.' grouping and ',' decimals, each row that is read carries the written amount, so '1.500' is fifteen hundred.",
        },
        model: modelOf,
        owns: ["src/sources/tu-caja.ts#readTuCajaExport"],
        resolve: (spec) => spec,
    });

    oracleProperty({
        calibrations: [
            {
                corrupt: corruptReading((reading) => ({
                    ...reading,
                    entries: reading.entries.map((entry) => ({ ...entry, day: "2000-01-01" })),
                })),
                history: { constructed: "a serial date and a pending row" },
                law: "days as written",
                name: "every day moved",
            },
        ],
        check: (_, observations, model) => {
            const reading = readingOf(observations);
            if (reading == null) {
                return violation("reading", String(observations[0]?.value), "days as written");
            }
            const got = reading.entries.map((entry) => [entry.row, entry.day]);
            const want = reading.entries.map((entry) => [entry.row, model[entry.row]?.day]);
            return differs("day of each read row", "days as written", got, want) ?? pass;
        },
        driver: (spec, observe) => {
            drive(spec, observe);
        },
        histories,
        id: "tu-caja-days-as-written",
        law: {
            authority:
                "packages/importer/src/types.ts SourceEntry.day 'Local calendar day, YYYY-MM-DD' and unreadRowCount; packages/importer/src/sources/tu-caja.test.ts:158 (an Excel serial date reads as its calendar day)",
            limits: "ISO, d/m/yyyy and Excel serial dates between 2020 and 2030 are generated, plus an invalid calendar day and a compact 20261203 number. Date-times and month-first text are outside.",
            statement:
                "For every sheet, a row that is read carries the calendar day its date cell names, and a date cell that names no calendar day leaves the row unread instead of inventing a day.",
        },
        model: modelOf,
        owns: ["src/sources/tu-caja.ts#readTuCajaExport"],
        resolve: (spec) => spec,
    });

    oracleProperty({
        calibrations: [
            {
                corrupt: corruptReading((reading) => ({
                    ...reading,
                    entries: reading.entries.map((entry) => ({ ...entry, income: !entry.income })),
                })),
                history: { constructed: "a serial date and a pending row" },
                law: "accounts and directions",
                name: "every direction flipped",
            },
        ],
        check: (_, observations, model) => {
            const reading = readingOf(observations);
            if (reading == null) {
                return violation("reading", String(observations[0]?.value), "accounts and directions");
            }
            const got = reading.entries.map((entry) => [entry.row, entry.income, entry.title]);
            const want = reading.entries.map((entry) => [entry.row, model[entry.row]?.income, model[entry.row]?.title]);
            return differs("direction and account of each read row", "accounts and directions", got, want) ?? pass;
        },
        driver: (spec, observe) => {
            drive(spec, observe);
        },
        histories,
        id: "tu-caja-accounts-and-directions",
        law: {
            authority:
                "packages/importer/src/sources/tu-caja.test.ts:76-117 (accounts are the sheet's account titles and the type column sets income or expense)",
            limits: "Account titles are exact; case and spacing variants are outside.",
            statement:
                "For every sheet, each row that is read lands on the account its Cuenta cell names and is an income exactly when its Tipo cell says income.",
        },
        model: modelOf,
        owns: ["src/sources/tu-caja.ts#readTuCajaExport"],
        resolve: (spec) => spec,
    });

    oracleProperty({
        calibrations: [
            {
                corrupt: corruptReading((reading) => ({
                    ...reading,
                    entries: reading.entries.map((entry) => ({ ...entry, cents: entry.cents + 1 })),
                })),
                history: { constructed: "a numeric cell beside comma-locale text" },
                law: "numeric amounts as numbers",
                name: "every amount one cent over",
            },
        ],
        check: (_, observations, model) => {
            const reading = readingOf(observations);
            if (reading == null) {
                return violation("reading", String(observations[0]?.value), "numeric amounts as numbers");
            }
            const got = reading.entries.map((entry) => [entry.row, entry.cents]);
            const want = model.map((value, index) => [index, value]);
            return differs("amount of each amount cell in cents", "numeric amounts as numbers", got, want) ?? pass;
        },
        driver: (history, observe) => {
            driveAmounts(history, observe);
        },
        histories: amountHistories,
        id: "tu-caja-numeric-amounts",
        law: {
            authority:
                "Decision by Daniel (GitHub danestves), 2026-12-04, design answer Q2: in a comma-locale Tu Caja file the text '1.500' is 1500, and numeric cells are read as numbers; packages/money/src/csv-read.ts detectDecimalSeparator and parseCsvAmount (the text cells decide the separator).",
            limits: "Amounts are positive with at most two decimals; numeric cells are finite dot-decimal numbers and text cells are '.'-grouped with ',' decimals, and when text cells are present at least one names the comma. Zero, negative and longer fractions, blank amounts, dot-decimal text files, and an all-text column with no comma decimal are outside; an all-numeric column has no text to name a locale, so only its numeric reading is judged.",
            statement:
                "For every Tu Caja workbook whose amount column holds numeric cells, alone or mixed with text cells in a comma-decimal locale, each row carries its written amount: a numeric cell at its exact number and a text cell at the value its '.'-grouped, ','-decimal text names, and the numeric cells never change which separator the text cells are read with.",
        },
        model: (history: AmountHistory) => history.rows.map(amountCents),
        owns: ["src/sources/tu-caja.ts#readTuCajaExport"],
        resolve: (history) => history,
    });

    oracleProperty({
        calibrations: [
            {
                driver: driveDetails((reading) => {
                    const { count, links } = categoryLinks(reading);
                    return { count, links: links.map((link, index) => (index === 2 ? links[0] : link)) };
                }),
                history: { constructed: "spellings on both sides" },
                law: "categories by side",
                name: "income linked to the expense category of the same name",
            },
        ],
        check: checkDetails("categories by side"),
        driver: driveDetails(categoryLinks),
        histories: {
            ...detailHistories,
            states: ["first spelling", "both sides", "distinct titles per side", "blank category"],
            constructed: [
                {
                    build: startingWith(
                        { category: " Cómida " },
                        { category: " comida " },
                        { category: "COMIDA", income: true },
                        { category: "Comida", income: true },
                        { category: "Comida" },
                        { category: "   " },
                        { category: "Café" },
                        { category: "Café", income: true },
                        { category: "Salario" },
                        { category: "Salario", income: true }
                    ),
                    enters: ["first spelling", "both sides", "distinct titles per side", "blank category"],
                    name: "spellings on both sides",
                },
            ],
        },
        id: "tu-caja-categories-by-side",
        law: {
            authority:
                "Decision by Daniel Esteves (GitHub danestves), 2026-12-15: Match category titles ignoring case and accents within each side, keeping the first trimmed spelling. A blank title gives no category.",
            limits: "Completed rows and pending rows with Spanish word titles and outer spaces. Category order, ID format and other metadata are outside.",
            statement:
                "For every sheet, readTuCajaExport links each read row to the one category for its title and side, ignoring case and accents and using the first trimmed spelling on that side, or to no category for a blank title.",
        },
        model: categoriesOf,
        owns: ["src/sources/tu-caja.ts#readTuCajaExport"],
        reached: ({ read }, _, { links }) => {
            const states = [];
            if (links.some((link, index) => link && link.title !== read[index]?.category.trim())) {
                states.push("first spelling");
            }
            if (
                read.some(
                    (row) =>
                        row.category.trim() &&
                        read.some((other) => row.income !== other.income && sameTitle(row.category, other.category))
                )
            ) {
                states.push("both sides");
            }
            if (
                [false, true].every(
                    (income) =>
                        new Set(links.filter((link) => link?.income === income).map((link) => link?.title)).size >= 3
                )
            ) {
                states.push("distinct titles per side");
            }
            if (links.includes(null)) {
                states.push("blank category");
            }
            return states;
        },
        resolve: resolveDetails,
    });

    oracleProperty({
        calibrations: [
            {
                driver: driveDetails((reading) => {
                    const linked = accountLinks(reading);
                    return {
                        ...linked,
                        entries: linked.entries.map((entry) => ({
                            ...entry,
                            account: entry.account && { ...entry.account, guess: entry.currency },
                        })),
                    };
                }),
                history: { constructed: "ambiguous and absent currency words" },
                law: "account currencies",
                name: "the fallback recorded as a guess",
            },
        ],
        check: checkDetails("account currencies"),
        driver: driveDetails(accountLinks),
        histories: {
            ...detailHistories,
            states: [
                "repeat account",
                "distinct spellings",
                "single currency",
                "whole phrase",
                "agreeing terms",
                "partial word",
                "ambiguous",
                "no match",
                "no account",
            ],
            constructed: [
                {
                    build: startingWith(
                        ...[
                            "Banesco",
                            " Banesco ",
                            "banesco",
                            "Bánesco",
                            "mi PAGO móvil hoy",
                            "PayPal Zinli",
                            "USDT",
                            "USDC",
                            "euro",
                            "Cuenta Bancolombia",
                        ].map((account) => ({ account }))
                    ),
                    enters: [
                        "repeat account",
                        "distinct spellings",
                        "single currency",
                        "whole phrase",
                        "agreeing terms",
                    ],
                    name: "account identity and whole words",
                },
                {
                    build: startingWith(
                        ...[
                            "Zelle Banesco",
                            "USDT/USDC",
                            "Efectivo",
                            "MiZelle",
                            "Eurozona",
                            "Pago no Movil",
                            "   ",
                        ].map((account) => ({ account }))
                    ),
                    enters: ["ambiguous", "no match", "no account", "partial word"],
                    name: "ambiguous and absent currency words",
                },
                ...currencyHistories(),
            ],
        },
        id: "tu-caja-account-currencies",
        law: {
            authority:
                "Decision by Daniel Esteves (GitHub danestves), 2026-12-15: An exact trimmed account title identifies one account. Whole words or phrases ignoring case and accents identify a currency only if they agree. Use a null guess and the import default otherwise. Entries use their account currency or the default without an account.",
            limits: "Sampled titles include the listed terms, pairs and triples separated by slashes, and nearby nonmatches. Account order, ID format and other metadata are outside.",
            statement:
                "For every sheet, readTuCajaExport keeps one account per exact trimmed title, guesses a currency only when whole words or phrases agree ignoring case and accents, uses the import default and a null guess otherwise, and gives each read row its account currency or the default for a blank account.",
        },
        model: accountsOf,
        owns: ["src/sources/tu-caja.ts#readTuCajaExport"],
        reached: ({ read }) => {
            const states = [];
            const titles = read.map((row) => row.account.trim()).filter(Boolean);
            if (new Set(titles).size < titles.length) {
                states.push("repeat account");
            }
            if (titles.some((title) => titles.some((other) => title !== other && sameTitle(title, other)))) {
                states.push("distinct spellings");
            }
            const matches = titles.map(currencyMatches);
            if (matches.some((choices) => choices.length === 1)) {
                states.push("single currency");
            }
            if (matches.flat().some(({ hits }) => hits.some((term) => term.includes(" ")))) {
                states.push("whole phrase");
            }
            if (matches.some((choices) => choices.length === 1 && choices.some(({ hits }) => hits.length > 1))) {
                states.push("agreeing terms");
            }
            if (
                titles.some(
                    (title, index) => matches[index]?.length === 0 && currencyTerms.some((term) => title.includes(term))
                )
            ) {
                states.push("partial word");
            }
            if (matches.some((choices) => choices.length > 1)) {
                states.push("ambiguous");
            }
            if (matches.some((choices) => choices.length === 0)) {
                states.push("no match");
            }
            if (titles.length < read.length) {
                states.push("no account");
            }
            return states;
        },
        resolve: resolveDetails,
    });

    oracleProperty({
        calibrations: [
            {
                driver: driveDetails(({ snapshot }) =>
                    snapshot.entries.map((entry, index) => (index === 0 ? "comida" : entry.note))
                ),
                history: { constructed: "repeat and longer note" },
                law: "notes without category echoes",
                name: "keep the repeated category as a note",
            },
        ],
        check: checkDetails("notes without category echoes"),
        driver: driveDetails(({ snapshot }) => snapshot.entries.map((entry) => entry.note)),
        histories: {
            ...detailHistories,
            states: ["repeated category", "longer note", "blank note", "note without category"],
            constructed: [
                {
                    build: startingWith(
                        { category: " Cómida ", name: " comida " },
                        { category: "Café", name: " Café con leche " },
                        { category: "Café", name: "Café" },
                        { category: "Comida", name: "COMIDA" },
                        { category: "Comida", name: "Comidas" },
                        { name: "   " },
                        { category: "", name: "Café" }
                    ),
                    enters: ["repeated category", "longer note", "blank note", "note without category"],
                    name: "repeat and longer note",
                },
            ],
        },
        id: "tu-caja-notes",
        law: {
            authority:
                "Decision by Daniel Esteves (GitHub danestves), 2026-12-15: Trim Nombre and suppress it only when it repeats the category ignoring case and accents.",
            limits: "Nombre and Categoría are text cells with Spanish words, single spaces between words and optional outer spaces.",
            statement:
                "For every read row, readTuCajaExport keeps the trimmed Nombre as the note unless it repeats the category ignoring case and accents, in which case the note is empty.",
        },
        model: notesOf,
        owns: ["src/sources/tu-caja.ts#readTuCajaExport"],
        reached: ({ read }) => {
            const states = [];
            if (read.some(({ category, name }) => name.trim() && sameTitle(category, name))) {
                states.push("repeated category");
            }
            if (read.some(({ category, name }) => category.trim() && name.trim().startsWith(`${category.trim()} `))) {
                states.push("longer note");
            }
            if (read.some(({ name }) => !name.trim())) {
                states.push("blank note");
            }
            if (read.some(({ category, name }) => !category.trim() && name.trim())) {
                states.push("note without category");
            }
            return states;
        },
        resolve: resolveDetails,
    });

    oracleProperty({
        calibrations: [
            {
                driver: driveDetails((reading) => timestamps(reading).map(({ note }) => ({ note, createdAt: 0 }))),
                history: { constructed: "same day across a pending row and another day" },
                law: "newest first",
                name: "tie all entries on the same day",
            },
            {
                driver: driveDetails((reading) => {
                    const entries = timestamps(reading);
                    const first = entries.find(({ note }) => note === "Row 0");
                    const second = entries.find(({ note }) => note === "Row 1");
                    if (first && second) {
                        [first.createdAt, second.createdAt] = [second.createdAt, first.createdAt];
                    }
                    return entries.sort((a, b) => b.createdAt - a.createdAt);
                }),
                history: { constructed: "same day across a pending row and another day" },
                law: "newest first",
                name: "swap same-day times and sort the output newest first",
            },
        ],
        check: (_, observations, rows) => {
            const [reading] = observations;
            if (reading?.checkpoint !== "reading") {
                return violation("reading", String(reading?.value), "newest first");
            }
            const entries = reading.value as ReturnType<typeof timestamps>;
            const times = new Map(entries.map(({ note, createdAt }) => [note, createdAt]));
            const previous = new Map<string, number>();
            for (const { day, name } of rows) {
                const time = times.get(name);
                const above = previous.get(day);
                if (time === undefined) {
                    return violation("same-day order", `Missing timestamp for ${name}`, "newest first");
                }
                if (above !== undefined && !(time < above)) {
                    return violation(
                        "same-day order",
                        `${name} on ${day}: expected ${time} < ${above}`,
                        "newest first"
                    );
                }
                previous.set(day, time);
            }
            return pass;
        },
        driver: driveDetails(timestamps),
        histories: {
            ...detailHistories,
            states: ["adjacent same day", "separated same day", "multiple days"],
            constructed: [
                {
                    build: startingWith({}, {}, { pending: true }, { day: "2024-02-29" }, {}),
                    enters: ["adjacent same day", "separated same day", "multiple days"],
                    name: "same day across a pending row and another day",
                },
            ],
        },
        id: "tu-caja-newest-first",
        law: {
            authority:
                "Decision by Daniel Esteves (GitHub danestves), 2026-12-15: Same-day order: a row lower in the sheet gets an earlier time (Tu Caja lists newest first).",
            limits: "Short sheets of ISO days with completed and pending rows. Exact times and ordering across days are free.",
            statement:
                "For every sheet, readTuCajaExport assigns each read row a strictly earlier createdAt than the rows above it read for the same day.",
        },
        model: ({ read }: DetailPlan) => read.map(({ day, name }) => ({ day, name })),
        owns: ["src/sources/tu-caja.ts#readTuCajaExport"],
        reached: (_, __, rows) => {
            const states = [];
            const days = rows.map(({ day }) => day);
            if (days.some((day, index) => day === days[index - 1])) {
                states.push("adjacent same day");
            }
            if (days.some((day, index) => days[index - 1] !== day && days.indexOf(day) < index)) {
                states.push("separated same day");
            }
            if (new Set(days).size > 1) {
                states.push("multiple days");
            }
            return states;
        },
        resolve: (history: DetailHistory) =>
            resolveDetails({
                ...history,
                rows: history.rows.map((row, index) => ({ ...row, name: `Row ${index}` })),
            }),
    });
});
