import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { useRef } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { MerchantTile } from "@/components/ledger/tiles";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";

import { useDateFormat } from "../home/format";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import type { LedgerList } from "./use-ledger-list";

const SELECTED = "bg-app-tint/10";

/** Every entry still to review, with the one the inspector holds marked. */
export function ReviewList({
    activeId,
    list,
    onSelect,
    rows,
    skipped,
}: {
    activeId: string | undefined;
    list: LedgerList;
    onSelect: (id: string) => void;
    rows: readonly FoldedRow[];
    skipped: ReadonlySet<string>;
}) {
    const { ledger } = useDashboard();
    const words = useIntlayer("dashboard-review-desk");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const queue = useRef<HTMLUListElement>(null);
    useLayoutMirror([activeId], () => {
        const area = queue.current;
        const item = area?.querySelector<HTMLElement>('[aria-current="true"]');
        if (area && item) {
            const offset = item.getBoundingClientRect().top - area.getBoundingClientRect().top;
            if (offset < 0 || offset + item.offsetHeight > area.clientHeight) {
                area.scrollTop += offset;
            }
        }
        return undefined;
    });
    return (
        <ul aria-label={words.title.value} ref={queue} className="flex max-h-[45dvh] flex-col overflow-y-auto p-2">
            {rows.map((row) => {
                const raw = list.catalog.transaction(row.id);
                const figure = figureOf(ledger, row);
                const active = row.id === activeId;
                const name = list.names.merchant(row);
                const entry = "fromId" in row ? null : row;
                const category = entry === null || entry.feeFor !== null ? "" : list.names.category(entry.topId);
                const account = entry === null ? "" : list.names.account(entry.accountId);
                return (
                    <li key={row.id}>
                        <button
                            aria-current={active ? "true" : undefined}
                            className={`focus-visible:ring-ring hover:bg-app-hover rounded-app-md flex min-h-13 w-full items-center gap-2.5 px-2.5 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset ${active ? SELECTED : ""}`}
                            onClick={() => onSelect(row.id)}
                            type="button"
                        >
                            <MerchantTile imageUrl={photoSrc(raw?.imageKey)} name={name} size="md" />
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="flex min-w-0 items-center gap-1.5">
                                    <span className="truncate font-medium">{name}</span>
                                    {skipped.has(row.id) ? (
                                        <span className="text-muted-foreground text-app-caption shrink-0 font-normal">
                                            {words.skipped}
                                        </span>
                                    ) : null}
                                </span>
                                <span className="text-muted-foreground text-app-caption wrap-anywhere">
                                    {[account, category, date.day(row.day), raw?.receipt ? words.receipt.value : null]
                                        .filter(Boolean)
                                        .join(" · ")}
                                </span>
                            </span>
                            <span
                                className={`shrink-0 font-mono font-medium tabular-nums ${entry?.income ? "text-app-income" : "text-app-spend"}`}
                            >
                                {money(entry?.income ? figure.amount : -figure.amount, ledger.currency, "always")}
                            </span>
                        </button>
                    </li>
                );
            })}
        </ul>
    );
}
