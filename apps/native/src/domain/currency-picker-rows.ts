import { CURRENCY_META, PICKABLE_CURRENCY_CODES } from "@outlayr/money/catalog";
import { isFavourite } from "@outlayr/money/favourite-currencies";

import { currencyName } from "@/i18n/currency-name";
import type { Language } from "@/i18n/languages";

export type CurrencyCode = (typeof PICKABLE_CURRENCY_CODES)[number];

export type CurrencyPickerRow =
    | { kind: "header"; key: string; section: "favourites" | "all" }
    | { kind: "hint"; key: string }
    | {
          kind: "currency";
          key: string;
          code: CurrencyCode;
          favourite: boolean;
          /**
           * The row draws its own separator, so the last in a section must skip it or it stacks a hairline against the
           * next header.
           */
          last: boolean;
      };

const BY_CODE: ReadonlyMap<string, CurrencyCode> = new Map(
    PICKABLE_CURRENCY_CODES.map((code): [string, CurrencyCode] => [code, code])
);

/** Lead the full list ahead of the alphabet. */
const SUGGESTED: readonly CurrencyCode[] = ["USD", "VES"];

/** Accents, and apostrophes: a keyboard types a curly one, and Tonga's paʻanga has a letter of its own for it. */
const UNTYPED = /[\p{M}'’ʻ]/gu;

function fold(text: string): string {
    return text.normalize("NFD").replaceAll(UNTYPED, "").toLowerCase().replaceAll("ß", "ss");
}

interface ListedCurrency {
    code: CurrencyCode;
    /** Every text a search can hit, folded, one per line. */
    haystack: string;
}

const LISTED = new Map<Language, readonly ListedCurrency[]>();

/** By name in the language on screen. Kept per language, since the list asks again on every keystroke. */
function listedCurrencies(language: Language): readonly ListedCurrency[] {
    const known = LISTED.get(language);
    if (known !== undefined) {
        return known;
    }
    const byName = PICKABLE_CURRENCY_CODES.filter((code) => !SUGGESTED.includes(code))
        .map((code) => ({ code, name: fold(currencyName(code, language)) }))
        .sort((left, right) => (left.name < right.name ? -1 : 1))
        .map(({ code }) => code);
    const listed = [...SUGGESTED, ...byName].map((code) => {
        const { name, symbol } = CURRENCY_META[code];
        return { code, haystack: fold([currencyName(code, language), name, code, symbol].join("\n")) };
    });
    LISTED.set(language, listed);
    return listed;
}

function currencyRow(code: CurrencyCode, favourite: boolean): CurrencyPickerRow {
    return { code, favourite, key: code, kind: "currency", last: false };
}

function closeSections(rows: CurrencyPickerRow[]): CurrencyPickerRow[] {
    for (let index = 0; index < rows.length; index += 1) {
        const row = rows[index];
        if (row === undefined || row.kind !== "currency") {
            continue;
        }
        const next = rows[index + 1];
        row.last = next === undefined || next.kind === "header";
    }
    return rows;
}

/**
 * A favourite appears only in the cluster: the full list leads with its suggested codes too, and repeats would stack
 * identical rows. A search returns flat so the match stays above the fold; an empty cluster keeps a hint row,
 * since nothing advertises the long press.
 */
export function currencyPickerRows(
    favourites: readonly string[],
    query: string,
    language: Language
): CurrencyPickerRow[] {
    const needle = fold(query.trim());
    const listed = listedCurrencies(language);

    if (needle !== "") {
        return closeSections(
            listed
                .filter(({ haystack }) => haystack.includes(needle))
                .map(({ code }) => currencyRow(code, isFavourite(favourites, code)))
        );
    }

    const cluster = favourites.flatMap((favourite) => {
        const code = BY_CODE.get(favourite);
        return code === undefined ? [] : [currencyRow(code, true)];
    });
    if (cluster.length === 0) {
        return closeSections([
            { key: "header:favourites", kind: "header", section: "favourites" },
            { key: "hint:favourites", kind: "hint" },
            { key: "header:all", kind: "header", section: "all" },
            ...listed.map(({ code }) => currencyRow(code, false)),
        ]);
    }

    const rest = listed
        .filter(({ code }) => !isFavourite(favourites, code))
        .map(({ code }) => currencyRow(code, false));

    return closeSections([
        { key: "header:favourites", kind: "header", section: "favourites" },
        ...cluster,
        { key: "header:all", kind: "header", section: "all" },
        ...rest,
    ]);
}
