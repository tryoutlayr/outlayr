import type { RunwayRow } from "@/data/runway";
import type { TranslateFn } from "@/i18n/context";

export function listText(items: readonly string[], t: TranslateFn): string {
    if (items.length === 0) {
        return "";
    }
    if (items.length === 1) {
        return items[0] ?? "";
    }
    const last = items.at(-1) ?? "";
    return `${items.slice(0, -1).join(", ")} ${t("runway.list.and")} ${last}`;
}

export function rowName(row: RunwayRow, t: TranslateFn) {
    return row.source.kind === "reserve" ? t("runway.reserveName") : row.name;
}
