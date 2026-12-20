import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import { accountLook } from "@outlayr/money/ledger-log";
import { isoDay } from "@outlayr/money/ledger-zone";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { heldBalance } from "@/components/dashboard/accounts/model";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useCategoryLook, useShortDay } from "@/components/dashboard/rules/parts";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Pick, useCategoryOptions } from "@/components/dashboard/transactions/entry-form-parts";
import { AccountTile } from "@/components/ledger/tiles";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { readRows } from "@/lib/import-file";
import type { CategoryChoice } from "@/lib/import-plan";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { transferAccounts } from "@/lib/transfer-create";

import type { Draft } from "./draft";
import { Card } from "./parts";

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
    icon?: ReactNode;
    label: string;
    value: string;
}
const NO_EXTRA: readonly PickOption[] = [];

/** An instant as the ledger's own short day, "Oct 28". */
export function useEntryDay() {
    const { ledger } = useDashboard();
    const short = useShortDay();
    return (at: number) => short(isoDay(at, ledger.offsetAt(at)));
}

export function useAccountOptions(plain = false) {
    const { ledger } = useDashboard();
    return transferAccounts(ledger.books).map((row) => ({
        currency: row.currency,
        icon: plain ? undefined : <AccountTile account={accountLook(row)} size="sm" />,
        label: row.name,
        value: row.localId,
    }));
}

export function AccountPick({
    disabled = false,
    extra = NO_EXTRA,
    onPick,
    plain = false,
    placeholder,
    value,
    withCode = false,
}: {
    disabled?: boolean;
    extra?: readonly PickOption[];
    onPick: (value: string) => void;
    /** Account names alone, without the tile, as the wizard's rail shows them. */
    plain?: boolean;
    placeholder?: string;
    value: string | null;
    /** Names the currency after the account, for the line where the destination is chosen. */
    withCode?: boolean;
}) {
    const options = useAccountOptions(plain);
    const named = options.map((option) => ({
        ...option,
        label: withCode ? `${option.label} · ${option.currency}` : option.label,
    }));
    return (
        <Pick
            className={plain ? "text-app-ink" : undefined}
            disabled={disabled}
            onPick={onPick}
            options={[...named, ...extra]}
            placeholder={placeholder}
            quiet={false}
            value={value}
        />
    );
}

/** The destination rail shared by upload and match: account, its currency and the balance it opens at. */
export function DestinationCard({
    accountId,
    disabled = false,
    onPick,
}: {
    accountId: string | null;
    disabled?: boolean;
    onPick: (value: string | null) => void;
}) {
    const { done, match, review } = useIntlayer("dashboard-import");
    const { money } = useDisplayFormat();
    const { ledger } = useDashboard();
    const account = openAccounts(ledger.books).find((row) => row.localId === accountId) ?? null;
    const balance = account === null ? null : heldBalance(ledger, account.localId);
    const balanceLabel = account ? done.balance({ account: account.name }) : match.field.balance;
    return (
        <Card title={match.intoAccount}>
            <div className="text-app-label flex min-h-10 items-center gap-3 border-b px-4">
                <span className="text-muted-foreground flex-none">{review.account}</span>
                <span className="ms-auto w-48 min-w-0">
                    <AccountPick
                        disabled={disabled}
                        onPick={(value) => onPick(value === NONE ? null : value)}
                        extra={[{ label: match.none.value, value: NONE }]}
                        withCode
                        placeholder={match.intoAccount.value}
                        value={accountId ?? NONE}
                    />
                </span>
            </div>
            <div className="text-app-label flex min-h-9 items-center gap-3 border-b px-4 last:border-0">
                <span className="text-muted-foreground flex-none">{match.field.currency}</span>
                <span className="dash-figure ms-auto truncate">{account?.currency ?? "–"}</span>
            </div>
            <div className="text-app-label flex min-h-9 items-center gap-3 px-4">
                <span className="text-muted-foreground min-w-0 flex-1 wrap-break-word">{balanceLabel}</span>
                <span className="dash-figure flex-none whitespace-nowrap">
                    {balance === null || account === null ? "–" : money(balance, account.currency)}
                </span>
            </div>
        </Card>
    );
}

const CHIP = "inline-flex min-w-0 max-w-full items-center gap-1.5 text-app-caption font-medium";

const NEW = "new:";

/** A category picker with search and groups, the same field review and resolve share. */
export function CategoryPick({
    choice,
    disabled = false,
    income,
    newName,
    onPick,
    quiet = false,
}: {
    choice: CategoryChoice;
    disabled?: boolean;
    income: boolean;
    /** What a new category would be called, offered when no existing one fits. */
    newName: string | null;
    onPick: (choice: CategoryChoice) => void;
    /** Borderless trigger for the Categories table, where the pick sits in a cell. */
    quiet?: boolean;
}) {
    const { flow, resolve } = useIntlayer("dashboard-import");
    const { ledger } = useDashboard();
    const options = useCategoryOptions(ledger, income);
    // A pending new category stays offered even once the ledger has one by that name, so the trigger shows it.
    const pending = choice.kind === "new" ? choice.name : null;
    const candidate = pending ?? newName;
    const offered =
        candidate !== null &&
        (pending !== null || !options.some((option) => option.label.toLowerCase() === candidate.toLowerCase()));
    const rows: typeof options = [...options];
    if (offered) {
        rows.unshift({
            icon: undefined,
            label: `${flow.createCategory.value} ${candidate}`,
            value: `${NEW}${candidate}`,
        });
    }
    rows.push({ icon: undefined, label: resolve.noCategory.value, value: NONE });
    let value = NONE;
    if (choice.kind === "existing") {
        value = choice.id;
    } else if (choice.kind === "new") {
        value = `${NEW}${choice.name}`;
    }
    return (
        <Pick
            className="h-auto! min-h-7 whitespace-normal! max-sm:min-h-11 [&_span]:wrap-anywhere [&_span]:whitespace-normal!"
            disabled={disabled}
            onPick={(next) => {
                if (next === NONE) {
                    onPick({ kind: "none" });
                    return;
                }
                if (next.startsWith(NEW)) {
                    onPick({ kind: "new", name: next.slice(NEW.length) });
                    return;
                }
                onPick({ id: next, kind: "existing" });
            }}
            options={rows}
            placeholder={resolve.pickCategory.value}
            quiet={quiet}
            value={value}
        />
    );
}

/** A finished import's category, read only: a colour dot and the name, with no pill around it. */
export function CategoryShown({ id }: { id: string | null }) {
    const { importing } = useIntlayer("dashboard-import");
    const look = useCategoryLook();
    const found = id === null ? null : look(id);
    if (!found) {
        return <span className={`${CHIP} text-primary`}>{importing.noCategory}</span>;
    }
    return (
        <span className={CHIP}>
            <i className="size-1.5 flex-none rounded-full" style={{ backgroundColor: found.color }} />
            <span className="min-w-0 wrap-break-word">{found.name}</span>
        </span>
    );
}

export function Pager({
    label,
    onNext,
    onPrevious,
    page,
    pages,
}: {
    label: ReactNode;
    onNext: () => void;
    onPrevious: () => void;
    page: number;
    pages: number;
}) {
    const { review } = useIntlayer("dashboard-import");
    return (
        <>
            <span className="text-muted-foreground">{label}</span>
            {pages > 1 ? (
                <span className="flex gap-1.5">
                    <button
                        aria-label={review.previous.value}
                        className="hover:bg-app-fill rounded-app-sm flex size-8 items-center justify-center border disabled:opacity-40"
                        disabled={page === 0}
                        onClick={onPrevious}
                        type="button"
                    >
                        <Glyph className="rotate-90" icon={ArrowDown01Icon} size={14} />
                    </button>
                    <button
                        aria-label={review.next.value}
                        className="hover:bg-app-fill rounded-app-sm flex size-8 items-center justify-center border disabled:opacity-40"
                        disabled={page >= pages - 1}
                        onClick={onNext}
                        type="button"
                    >
                        <Glyph className="-rotate-90" icon={ArrowDown01Icon} size={14} />
                    </button>
                </span>
            ) : null}
        </>
    );
}
