import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import {
    Combobox,
    ComboboxContent,
    ComboboxEmpty,
    ComboboxInput,
    ComboboxItem,
    ComboboxList,
    ComboboxTrigger,
} from "@/components/ui/combobox";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { pickMatches } from "@/lib/pick-match";

import { useCategoryOptions } from "../transactions/entry-form-parts";

const NO_ACCOUNT = "none";
const TRIGGER =
    "border-app-rule bg-app-input text-app-body text-app-ink hover:bg-app-input data-popup-open:border-app-strong aria-invalid:border-app-warn h-app-control w-full min-w-0 justify-between gap-2 rounded-app-sm px-3 text-left font-normal shadow-(--shadow-app-panel)";

interface SearchItem {
    icon?: ReactNode;
    label: string;
    parent?: string;
    value: string;
}

// Pick skips search for small ledgers. Both fields must stay searchable even with one account.
function SearchPick({
    ariaLabel,
    emptyLabel,
    invalid = false,
    items,
    onPick,
    placeholder,
    searchLabel,
    value,
}: {
    ariaLabel: string;
    emptyLabel: (query: string) => string;
    invalid?: boolean;
    items: readonly SearchItem[];
    onPick: (value: string) => void;
    placeholder: string;
    searchLabel: string;
    value: string | null;
}) {
    const [query, setQuery] = useState("");
    const selected = items.find((item) => item.value === value) ?? null;
    return (
        <Combobox
            autoHighlight
            filter={(option, next) => pickMatches(option, next)}
            inputValue={query}
            isItemEqualToValue={(item, choice) => item.value === choice.value}
            items={items}
            itemToStringLabel={(item) => item.label}
            itemToStringValue={(item) => item.value}
            onInputValueChange={setQuery}
            onOpenChange={(open) => {
                if (!open) {
                    setQuery("");
                }
            }}
            onValueChange={(next) => {
                if (next) {
                    onPick(next.value);
                }
            }}
            value={selected}
        >
            <ComboboxTrigger
                aria-invalid={invalid || undefined}
                aria-label={ariaLabel}
                render={<Button className={TRIGGER} variant="outline" />}
            >
                {selected?.icon}
                <span className="min-w-0 flex-1 truncate">{selected?.label ?? placeholder}</span>
            </ComboboxTrigger>
            <ComboboxContent
                align="start"
                className="flex w-[max(var(--anchor-width),15rem)] max-w-[min(22rem,var(--available-width))] flex-col"
            >
                <ComboboxInput aria-label={searchLabel} placeholder={searchLabel} showTrigger={false} />
                <ComboboxEmpty>{emptyLabel(query.trim())}</ComboboxEmpty>
                <ComboboxList>
                    {(item: SearchItem) => (
                        <ComboboxItem key={item.value} value={item} className="min-h-app-control-sm">
                            {item.icon}
                            <span className="min-w-0 wrap-anywhere whitespace-normal">
                                {item.label}
                                {item.parent && query.trim() ? (
                                    <span className="text-app-caption text-app-muted block">{item.parent}</span>
                                ) : null}
                            </span>
                        </ComboboxItem>
                    )}
                </ComboboxList>
            </ComboboxContent>
        </Combobox>
    );
}

/** Open accounts, plus the picked one when it has since been closed. */
export function AccountPick({ onPick, value }: { onPick: (id: string | null) => void; value: string | null }) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const { ledger } = useDashboard();
    const accounts = openAccounts(ledger.books);
    const picked = ledger.books.accounts.find((row) => row.localId === value);
    const shown = picked && !accounts.includes(picked) ? [...accounts, picked] : accounts;
    const items: SearchItem[] = [
        { label: copy.form.noAccount.value, value: NO_ACCOUNT },
        ...shown.map((row) => ({ label: row.name, value: row.localId })),
    ];
    return (
        <SearchPick
            ariaLabel={copy.fields.account.value}
            emptyLabel={(query) => copy.search.noAccount({ query }).value}
            items={items}
            onPick={(next) => onPick(next === NO_ACCOUNT ? null : next)}
            placeholder={copy.form.noAccount.value}
            searchLabel={copy.search.accounts.value}
            value={value ?? NO_ACCOUNT}
        />
    );
}

export function CategoryPick({
    income,
    invalid = false,
    onPick,
    value,
}: {
    income: boolean;
    invalid?: boolean;
    onPick: (id: string) => void;
    value: string | null;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const { ledger } = useDashboard();
    const options = useCategoryOptions(ledger, income);
    const items: SearchItem[] = options.map((option) => ({
        icon: option.parent ? undefined : option.icon,
        label: option.label,
        parent: option.parent,
        value: option.value,
    }));
    return (
        <SearchPick
            ariaLabel={copy.fields.category.value}
            emptyLabel={(query) => copy.search.noCategory({ query }).value}
            invalid={invalid}
            items={items}
            onPick={onPick}
            placeholder={copy.form.pickCategory.value}
            searchLabel={copy.search.categories.value}
            value={value}
        />
    );
}
