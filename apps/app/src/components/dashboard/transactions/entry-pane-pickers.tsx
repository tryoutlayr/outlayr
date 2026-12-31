import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { accountLook } from "@outlayr/money/ledger-log";
import { useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AccountTile } from "@/components/ledger/tiles";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { useCategoryOptions } from "./entry-form-parts";
import type { PickOption } from "./entry-form-parts";

const NO_ACCOUNT = "none";
const TOKEN =
    "group rounded-app-sm text-app-body text-app-ink data-open:text-app-tint inline-flex max-w-full min-w-0 items-center gap-1.5 text-start outline-none focus-visible:ring-3 focus-visible:ring-ring/30";
const UNDERLINE =
    "min-w-0 underline decoration-app-ghost decoration-1 underline-offset-4 group-data-open:text-app-tint group-data-open:decoration-app-tint hover:decoration-app-tint";

interface PickerProps {
    autoOpen?: boolean;
    children: ReactNode;
    createDisabled?: (query: string) => boolean;
    createLabel?: string;
    current: string | null;
    emptyLabel: string;
    onCreate?: (query: string) => void;
    onOpenChange?: (open: boolean) => void;
    onPick: (value: string) => void;
    options: readonly PickOption[];
    placeholder: string;
    searchLabel: string;
    triggerRef?: RefObject<HTMLButtonElement | null>;
    wide?: boolean;
}

function Picker({
    autoOpen = false,
    children,
    createDisabled,
    createLabel,
    current,
    emptyLabel,
    onCreate,
    onOpenChange,
    onPick,
    options,
    placeholder,
    searchLabel,
    triggerRef,
    wide = false,
}: PickerProps) {
    const [open, setOpen] = useState(autoOpen);
    const [query, setQuery] = useState("");
    const needle = query.trim().toLocaleLowerCase();
    const shown = options.filter(
        (option) =>
            needle === "" ||
            option.label.toLocaleLowerCase().includes(needle) ||
            (option.parent ?? "").toLocaleLowerCase().includes(needle)
    );
    const change = (next: boolean) => {
        setOpen(next);
        if (!next) {
            setQuery("");
        }
        onOpenChange?.(next);
    };
    return (
        <Popover onOpenChange={change} open={open}>
            <PopoverTrigger className={TOKEN} ref={triggerRef}>
                {children}
            </PopoverTrigger>
            <PopoverContent
                align="start"
                className={
                    wide
                        ? "w-[21.5rem] max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0"
                        : "w-64 gap-0 overflow-hidden p-0"
                }
                sideOffset={6}
            >
                <Command
                    className="[&_[data-slot=command-input]]:text-app-body [&_[data-slot=command-input-wrapper]]:h-10 [&_[data-slot=command-input-wrapper]]:px-3"
                    filter={false}
                    onQueryChange={setQuery}
                    query={query}
                >
                    <CommandInput
                        aria-label={searchLabel}
                        autoFocus
                        onEscape={() => change(false)}
                        placeholder={placeholder}
                    />
                    <CommandList className="max-h-72 p-1.5">
                        {shown.length === 0 ? (
                            <p className="text-muted-foreground text-app-label px-2 py-2">{emptyLabel}</p>
                        ) : (
                            shown.map((option) => (
                                <CommandItem
                                    className={option.parent ? "ps-7" : undefined}
                                    key={option.value}
                                    onSelect={() => {
                                        onPick(option.value);
                                        change(false);
                                    }}
                                    value={option.value}
                                >
                                    {option.icon}
                                    <span className="min-w-0 flex-1 wrap-anywhere whitespace-normal">
                                        {option.label}
                                    </span>
                                    {option.secondary ? (
                                        <span className="text-muted-foreground text-app-caption shrink-0 font-mono tabular-nums">
                                            {option.secondary}
                                        </span>
                                    ) : null}
                                    {option.value === current ? (
                                        <HugeiconsIcon className="text-app-tint shrink-0" icon={Tick02Icon} size={14} />
                                    ) : null}
                                </CommandItem>
                            ))
                        )}
                        {onCreate === undefined ? null : (
                            <>
                                <div className="bg-app-rule my-1 h-px" />
                                <CommandItem
                                    disabled={createDisabled?.(query) === true}
                                    onSelect={() => {
                                        onCreate(query);
                                        change(false);
                                    }}
                                    value="create"
                                >
                                    <HugeiconsIcon className="text-muted-foreground" icon={Add01Icon} size={14} />
                                    <span className="min-w-0 wrap-anywhere">{createLabel}</span>
                                </CommandItem>
                            </>
                        )}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}

interface CategoryTokenProps {
    autoOpen?: boolean;
    current: string | null;
    income: boolean;
    label: string;
    onCreate: (name: string) => void;
    onPick: (categoryId: string) => void;
    triggerRef?: RefObject<HTMLButtonElement | null>;
    uncategorized: boolean;
    wide?: boolean;
}

export function CategoryToken({
    autoOpen = false,
    current,
    income,
    label,
    onCreate,
    onPick,
    triggerRef,
    uncategorized,
    wide = false,
}: CategoryTokenProps) {
    const { ledger } = useDashboard();
    const { form, record } = useIntlayer("dashboard-transactions");
    const { filters } = useIntlayer("dashboard");
    const options = useCategoryOptions(ledger, income);
    const color = uncategorized ? undefined : ledger.categories.get(current ?? "")?.color;
    return (
        <Picker
            autoOpen={autoOpen}
            createDisabled={(query) => query.trim() === ""}
            createLabel={record.addCategory.value}
            current={current}
            emptyLabel={form.none.value}
            onCreate={onCreate}
            onPick={onPick}
            options={options}
            placeholder={record.chooseCategory.value}
            searchLabel={filters.searchCategories.value}
            triggerRef={triggerRef}
            wide={wide}
        >
            {uncategorized ? null : (
                <span aria-hidden className="rounded-app-xs size-2 shrink-0" style={{ backgroundColor: color }} />
            )}
            <span className={uncategorized ? `${UNDERLINE} text-app-warn` : UNDERLINE}>{label}</span>
        </Picker>
    );
}

interface AccountTokenProps {
    accountId: string | null;
    label: string;
    onCreateAccount: () => void;
    onPick: (accountId: string | null) => void;
    triggerRef?: RefObject<HTMLButtonElement | null>;
}

export function AccountToken({ accountId, label, onCreateAccount, onPick, triggerRef }: AccountTokenProps) {
    const { ledger, overview } = useDashboard();
    const { detail, form } = useIntlayer("dashboard-transactions");
    const { filters } = useIntlayer("dashboard");
    const { money } = useDisplayFormat();
    const current = accountId ?? NO_ACCOUNT;
    const shownAccounts = openAccounts(ledger.books);
    const currentDoc = ledger.books.accounts.find((row) => row.localId === accountId);
    const accounts = currentDoc && !shownAccounts.includes(currentDoc) ? [...shownAccounts, currentDoc] : shownAccounts;
    const balances = new Map(overview.balances.accounts.map((row) => [row.id, row]));
    const options: PickOption[] = [
        ...accounts.map((row) => {
            const balance = balances.get(row.localId);
            return {
                icon: <AccountTile account={accountLook(row)} size="sm" />,
                label: row.name,
                secondary: balance ? money(balance.balance, balance.currency) : undefined,
                value: row.localId,
            };
        }),
        { label: form.none.value, value: NO_ACCOUNT },
    ];
    return (
        <Picker
            createLabel={form.createAccount.value}
            current={current}
            emptyLabel={form.none.value}
            onCreate={onCreateAccount}
            onPick={(value) => onPick(value === NO_ACCOUNT ? null : value)}
            options={options}
            placeholder={detail.chooseAccount.value}
            searchLabel={filters.searchAccounts.value}
            triggerRef={triggerRef}
        >
            <span className={UNDERLINE}>{label}</span>
        </Picker>
    );
}
