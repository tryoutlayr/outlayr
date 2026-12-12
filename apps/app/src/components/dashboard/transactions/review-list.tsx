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

const GRID = "grid grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_minmax(0,1fr)_5.5rem_6.5rem] items-center gap-3";
const SELECTED = "before:absolute before:inset-y-0 before:start-0 before:w-0.5 before:bg-app-tint before:content-['']";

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
    const { columns } = useIntlayer("dashboard-ledger");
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
        <div className="flex min-w-0 flex-col">
            <div
                aria-hidden
                className={`${GRID} border-border text-muted-foreground text-app-label min-h-10 border-b px-4`}
            >
                <span>{columns.merchant}</span>
                <span>{columns.category}</span>
                <span>{columns.account}</span>
                <span>{columns.date}</span>
                <span className="text-end">{columns.amount}</span>
            </div>
            <ul aria-label={words.title.value} ref={queue} className="max-h-[45dvh] overflow-y-auto">
                {rows.map((row) => {
                    const raw = list.catalog.transaction(row.id);
                    const figure = figureOf(ledger, row);
                    const active = row.id === activeId;
                    const name = list.names.merchant(row);
                    const entry = "fromId" in row ? null : row;
                    const category = entry === null || entry.feeFor !== null ? "" : list.names.category(entry.topId);
                    return (
                        <li key={row.id}>
                            <button
                                aria-current={active ? "true" : undefined}
                                className={`${GRID} hover:bg-app-hover focus-visible:ring-ring aria-[current=true]:bg-app-tint/10 relative min-h-14 w-full px-4 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset ${active ? SELECTED : ""}`}
                                onClick={() => onSelect(row.id)}
                                type="button"
                            >
                                <span className="flex min-w-0 items-center gap-2.5">
                                    <MerchantTile imageUrl={photoSrc(raw?.imageKey)} name={name} size="lg" />
                                    <span className="flex min-w-0 flex-col">
                                        <span className="flex min-w-0 items-center gap-1.5">
                                            <span className="truncate font-medium">{name}</span>
                                            {skipped.has(row.id) ? (
                                                <span className="text-muted-foreground text-app-caption shrink-0 font-normal">
                                                    {words.skipped}
                                                </span>
                                            ) : null}
                                        </span>
                                        {raw?.receipt == null ? null : (
                                            <span className="text-muted-foreground text-app-caption truncate">
                                                {words.receipt}
                                            </span>
                                        )}
                                    </span>
                                </span>
                                <span className="text-muted-foreground truncate">{category}</span>
                                <span className="text-muted-foreground truncate">
                                    {entry === null ? "" : list.names.account(entry.accountId)}
                                </span>
                                <span className="text-muted-foreground font-mono tabular-nums">
                                    {date.day(row.day)}
                                </span>
                                <span
                                    className={`text-end font-mono font-medium tabular-nums ${entry?.income ? "text-app-income" : ""}`}
                                >
                                    {money(entry?.income ? figure.amount : -figure.amount, ledger.currency, "always")}
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
