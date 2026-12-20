import { isoDay } from "@outlayr/money/ledger-zone";
import { useIntlayer } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useShortDay } from "@/components/dashboard/rules/parts";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { readRows } from "@/lib/import-file";
import { transferAccounts } from "@/lib/transfer-create";

import type { Draft } from "./draft";

export const NONE = "none";

const HAS_EXTENSION = /\.[^./\\]+$/;

/** The file name a person sees, with the extension its source implies. */
export function draftName(draft: Pick<Draft, "name" | "source">) {
    let extension = "";
    if (draft.source === "csv") {
        extension = ".csv";
    } else if (draft.source === "pdf") {
        extension = ".pdf";
    }
    return extension !== "" && !HAS_EXTENSION.test(draft.name) ? `${draft.name}${extension}` : draft.name;
}

/** The draft rail's second line: the date span when the file reads as dates, then the row count. */
export function DraftMeta({ draft }: { draft: Draft }) {
    const { ledger } = useDashboard();
    const date = useDateFormat();
    const { flow, match, resolve } = useIntlayer("dashboard-import");
    const count = draft.rows.length;
    const rows = resolve.rowsCount({ count });
    if (draft.dateFormat === null) {
        return (
            <>
                {match.dateOrderPending} · {rows}
            </>
        );
    }
    const parsed = readRows({ header: draft.header, rows: draft.rows, width: draft.header.length }, draft.targets, {
        dateFormat: draft.dateFormat,
        offsetAt: ledger.offsetAt,
    });
    const days = parsed.rows.map((row) => isoDay(row.at, ledger.offsetAt(row.at))).toSorted();
    const [first] = days;
    const last = days.at(-1);
    if (first === undefined || last === undefined) {
        return rows;
    }
    const range = first === last ? date.full(first) : flow.dateRange({ first: date.day(first), last: date.full(last) });
    return (
        <>
            {range} · {rows}
        </>
    );
}

interface PickOption {
    label: string;
    value: string;
}

/** An instant as the ledger's own short day, "Oct 28". */
export function useEntryDay() {
    const { ledger } = useDashboard();
    const short = useShortDay();
    return (at: number) => short(isoDay(at, ledger.offsetAt(at)));
}

export function AccountPick({
    disabled = false,
    extra,
    editKey,
    onPick,
    placeholder,
    value,
}: {
    disabled?: boolean;
    extra: readonly PickOption[];
    editKey?: string;
    onPick: (value: string) => void;
    placeholder?: string;
    value: string | null;
}) {
    const { ledger } = useDashboard();
    const items = [...transferAccounts(ledger.books).map((row) => ({ label: row.name, value: row.localId })), ...extra];
    return (
        <Select
            disabled={disabled}
            items={items}
            onValueChange={(next) => {
                if (next !== null) {
                    onPick(next);
                }
            }}
            value={value}
        >
            <SelectTrigger data-edit={editKey ?? placeholder} aria-label={placeholder} className="w-full max-sm:h-11!">
                <SelectValue placeholder={placeholder} />
            </SelectTrigger>
            <SelectContent>
                {items.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                        {item.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
