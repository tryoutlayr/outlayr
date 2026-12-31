import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { accountLook } from "@outlayr/money/ledger-log";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { toggledAccounts } from "@/components/dashboard/shell/filters";
import { AccountTile } from "@/components/ledger/tiles";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { PopoverAnchor } from "@/components/ui/popover";
import { highlightList } from "@/components/ui/popup-motion";
import { Separator } from "@/components/ui/separator";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { useCategoryName } from "./format";
import { accountBalances, categoryChoices } from "./model";

function useFilterSearch(searchLabel: string) {
    const [query, setQuery] = useState("");
    const needle = query.trim().toLocaleLowerCase();
    const matches = (name: string) => name.toLocaleLowerCase().includes(needle);
    const forget = (open: boolean) => {
        if (!open) {
            setQuery("");
        }
    };
    const search = (
        <InputGroup className="mb-1.5 shrink-0" variant="panel">
            <InputGroupAddon>
                <HugeiconsIcon icon={Search01Icon} size={15} strokeWidth={2} />
            </InputGroupAddon>
            <InputGroupInput
                aria-label={searchLabel}
                className="pointer-coarse:text-base"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                    // Typing stays in the field; the menu's typeahead would otherwise take each letter.
                    if (event.key !== "Escape" && event.key !== "ArrowDown" && event.key !== "ArrowUp") {
                        event.stopPropagation();
                    }
                }}
                placeholder={searchLabel}
                value={query}
            />
        </InputGroup>
    );
    return { forget, matches, search };
}

const SENTENCE_LINK =
    "text-app-ink decoration-app-rule hover:decoration-app-ink text-app-label inline cursor-pointer align-baseline border-0 bg-transparent p-0 underline decoration-1 underline-offset-[3px] transition-colors outline-none focus-visible:rounded-app-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-tint";
const SENTENCE_ROW =
    "hover:bg-app-hover rounded-app-sm text-app-label flex min-h-8.5 w-full shrink-0 items-center gap-2 px-2 py-1.5 text-start outline-none focus-visible:bg-app-hover wrap-anywhere whitespace-normal";

function Tick({ show }: { show: boolean }) {
    return show ? (
        <HugeiconsIcon className="text-app-ink ms-auto shrink-0" icon={Tick02Icon} size={15} strokeWidth={2} />
    ) : null;
}

export function AccountFilter({ anchor, quiet }: { anchor?: PopoverAnchor; quiet: boolean }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { money } = useDisplayFormat();
    const { filters: copy } = useIntlayer("dashboard-home");
    const { filters: base } = useIntlayer("dashboard");
    const { forget, matches, search } = useFilterSearch(base.searchAccounts.value);
    const accounts = openAccounts(ledger.books);
    if (accounts.length < 2) {
        return null;
    }
    const balances = new Map(
        accountBalances(ledger, filters.range, quiet, []).accounts.map((each) => [each.id, each.balance])
    );
    let label: ReactNode = copy.allAccounts;
    if (filters.accounts.length === 1) {
        const only = ledger.accounts.get(filters.accounts[0] ?? "")?.name;
        label = only || copy.accountsCount({ count: 1 });
    } else if (filters.accounts.length > 0) {
        label = copy.accountsCount({ count: filters.accounts.length });
    }
    return (
        <Popover onOpenChange={forget}>
            <PopoverTrigger className={SENTENCE_LINK}>{label}</PopoverTrigger>
            <PopoverContent align="end" anchor={anchor} className="w-67 max-w-[calc(100vw-2rem)] p-1.5" sideOffset={6}>
                {search}
                <div
                    ref={highlightList}
                    data-buttons="all"
                    className="dash-menu-list flex max-h-80 flex-col gap-0.5 overflow-y-auto"
                >
                    <button
                        aria-pressed={filters.accounts.length === 0}
                        className={`${SENTENCE_ROW} ${filters.accounts.length === 0 ? "font-medium" : ""}`}
                        onClick={() => setFilters({ accounts: [] })}
                        type="button"
                    >
                        <span>{base.allAccounts}</span>
                        <Tick show={filters.accounts.length === 0} />
                    </button>
                    <Separator className="bg-app-rule" />
                    {accounts
                        .filter((account) => matches(account.name))
                        .map((account) => {
                            const on = filters.accounts.includes(account.localId);
                            return (
                                <button
                                    aria-pressed={on}
                                    className={SENTENCE_ROW}
                                    key={account.localId}
                                    onClick={() =>
                                        setFilters({ accounts: toggledAccounts(filters.accounts, account.localId) })
                                    }
                                    type="button"
                                >
                                    <AccountTile account={accountLook(account)} size="sm" />
                                    <span className={`min-w-0 flex-1 ${on ? "font-medium" : ""}`}>{account.name}</span>
                                    <span className="dash-figure text-app-muted text-app-caption">
                                        {money(balances.get(account.localId) ?? 0, ledger.currency)}
                                    </span>
                                    <Tick show={on} />
                                </button>
                            );
                        })}
                </div>
            </PopoverContent>
        </Popover>
    );
}

export function CategoryFilter({ anchor }: { anchor?: PopoverAnchor }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { money } = useDisplayFormat();
    const { filters: copy } = useIntlayer("dashboard-home");
    const { filters: base } = useIntlayer("dashboard");
    const { forget, matches, search } = useFilterSearch(base.searchCategories.value);
    const categoryName = useCategoryName();
    const choices = categoryChoices(ledger, filters.range, { accounts: filters.accounts }, filters.categories);
    const rows = [...choices.recent, ...choices.all].filter((each) => matches(categoryName(each)));
    const picked = filters.categories;
    let label: ReactNode = copy.allCategories;
    if (picked.length === 1) {
        const category = ledger.categories.get(picked[0] ?? "");
        label = category ? categoryName(category) : copy.allCategories;
    } else if (picked.length > 1) {
        label = copy.categoriesCount({ count: picked.length });
    }
    const toggle = (id: string) => {
        setFilters({
            categories: picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id],
        });
    };
    return (
        <Popover onOpenChange={forget}>
            <PopoverTrigger className={SENTENCE_LINK}>{label}</PopoverTrigger>
            <PopoverContent align="end" anchor={anchor} className="w-67 max-w-[calc(100vw-2rem)] p-1.5" sideOffset={6}>
                {search}
                <div
                    ref={highlightList}
                    data-buttons="all"
                    className="dash-menu-list flex max-h-80 flex-col gap-0.5 overflow-y-auto"
                >
                    <button
                        aria-pressed={picked.length === 0}
                        className={`${SENTENCE_ROW} ${picked.length === 0 ? "font-medium" : ""}`}
                        onClick={() => setFilters({ categories: [] })}
                        type="button"
                    >
                        <span>{base.allCategories}</span>
                        <Tick show={picked.length === 0} />
                    </button>
                    <Separator className="bg-app-rule" />
                    {rows.map((category) => {
                        const on = picked.includes(category.id);
                        return (
                            <button
                                aria-pressed={on}
                                className={SENTENCE_ROW}
                                key={category.id}
                                onClick={() => toggle(category.id)}
                                type="button"
                            >
                                <span
                                    aria-hidden
                                    className="size-2 shrink-0 rounded-full"
                                    style={{ backgroundColor: category.color }}
                                />
                                <span className={`min-w-0 flex-1 ${on ? "font-medium" : ""}`}>
                                    {categoryName(category)}
                                </span>
                                <span className="dash-figure text-app-muted text-app-caption">
                                    {money(category.total, ledger.currency)}
                                </span>
                                <Tick show={on} />
                            </button>
                        );
                    })}
                </div>
            </PopoverContent>
        </Popover>
    );
}
