import { Combobox } from "@base-ui/react/combobox";
import type { BaseUIEvent } from "@base-ui/react/types";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { pickMatches } from "@/lib/pick-match";
import { cn } from "@/lib/utils";

import { useCategoryOptions } from "../transactions/entry-form-parts";

const NO_ACCOUNT = "none";
// SAFETY: Combobox.Root's type omits the "always" mode its engine reads; the first row needs it on open.
const OPEN_HIGHLIGHT = "always" as never;
const POPUP =
    "app-shell app-list ph-no-capture bg-app-float border-app-strong rounded-app-lg shadow-(--shadow-app-popover) flex max-h-(--available-height) w-[max(var(--anchor-width),15rem)] max-w-[min(22rem,var(--available-width))] flex-col overflow-hidden p-1 outline-none";
const OPTION =
    "data-highlighted:bg-app-highlight data-highlighted:text-app-ink flex min-h-app-control-sm cursor-default items-center gap-2 rounded-app-sm py-0.75 px-2 text-app-body outline-none select-none";
const SEARCH_ROW =
    "border-app-rule text-app-muted -mx-1 -mt-1 mb-1 flex h-app-control shrink-0 items-center gap-2 border-b px-3";
const LIST = "max-h-[min(18rem,var(--available-height))] min-h-0 overflow-y-auto overscroll-contain";
const TRIGGER =
    "border-app-rule bg-app-input text-app-body text-app-ink hover:bg-app-input data-popup-open:border-app-strong aria-invalid:border-app-warn h-app-control w-full min-w-0 justify-between gap-2 rounded-app-sm px-3 text-left font-normal shadow-(--shadow-app-panel)";

interface SearchItem {
    icon?: ReactNode;
    label: string;
    parent?: string;
    value: string;
}

const isComposing = (event: KeyboardEvent<HTMLInputElement>) => event.nativeEvent.isComposing || event.keyCode === 229;

const preventBaseUI = (event: KeyboardEvent<HTMLInputElement>) => {
    // SAFETY: Base UI merges this handler with an event carrying preventBaseUIHandler.
    (event as BaseUIEvent<KeyboardEvent<HTMLInputElement>>).preventBaseUIHandler();
};

/**
 * Base UI restores its open anchor only when its own input clears, so a controlled Escape clear
 * has to reach the input as an edit instead of a prop write.
 */
const clearTyped = (input: HTMLInputElement | null) => {
    const setValue =
        input === null ? undefined : Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (input === null || setValue === undefined) {
        return false;
    }
    setValue.call(input, "");
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
    return true;
};

function SearchPick({
    ariaLabel,
    disabled = false,
    emptyLabel,
    invalid = false,
    items,
    className,
    onPick,
    placeholder,
    searchLabel,
    value,
}: {
    ariaLabel: string;
    className?: string;
    disabled?: boolean;
    emptyLabel: (query: string) => string;
    invalid?: boolean;
    items: readonly SearchItem[];
    onPick: (value: string) => void;
    placeholder: string;
    searchLabel: string;
    value: string | null;
}) {
    const generated = useId();
    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    const highlighted = useRef<SearchItem | null>(null);
    const input = useRef<HTMLInputElement>(null);
    const selected = items.find((item) => item.value === value) ?? null;
    const needle = query.trim();
    const visible = items.filter((item) => pickMatches(item, query));
    const close = () => {
        setOpen(false);
        setQuery("");
    };
    const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Enter" && isComposing(event)) {
            preventBaseUI(event);
            return;
        }
        if (isComposing(event)) {
            return;
        }
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            preventBaseUI(event);
            if (query === "") {
                close();
            } else if (!clearTyped(input.current)) {
                setQuery("");
            }
            return;
        }
        if (event.key === "Enter" && highlighted.current === null) {
            event.preventDefault();
            preventBaseUI(event);
        }
    };
    return (
        <Combobox.Root
            autoHighlight={selected === null ? OPEN_HIGHLIGHT : true}
            disabled={disabled}
            filter={(option, next) => pickMatches(option, next)}
            inputValue={query}
            isItemEqualToValue={(item, choice) => item.value === choice.value}
            items={items}
            itemToStringLabel={(item) => item.label}
            itemToStringValue={(item) => item.value}
            onInputValueChange={setQuery}
            onItemHighlighted={(option) => {
                highlighted.current = option ?? null;
            }}
            onOpenChange={(next, details) => {
                if (!next && details.reason === "escape-key" && query !== "") {
                    details.cancel();
                    if (!clearTyped(input.current)) {
                        setQuery("");
                    }
                    return;
                }
                setOpen(next);
                if (!next) {
                    setQuery("");
                }
            }}
            onValueChange={(next) => {
                if (next !== null) {
                    onPick(next.value);
                }
            }}
            open={open}
            value={selected}
        >
            <Combobox.Trigger
                aria-invalid={invalid || undefined}
                aria-label={ariaLabel}
                disabled={disabled}
                id={generated}
                render={<Button className={cn(TRIGGER, className)} variant="outline" />}
            >
                {selected?.icon}
                <span
                    className="text-app-body min-w-0 flex-1 wrap-anywhere whitespace-normal"
                    data-placeholder={selected === null ? "" : undefined}
                >
                    {selected?.label ?? placeholder}
                </span>
                <HugeiconsIcon
                    className="text-app-muted pointer-events-none size-4 shrink-0"
                    icon={ArrowDown01Icon}
                    strokeWidth={1.6}
                />
            </Combobox.Trigger>
            <Combobox.Portal>
                <Combobox.Positioner align="start" className="z-60" sideOffset={6}>
                    <Combobox.Popup className={POPUP}>
                        <div className={SEARCH_ROW}>
                            <HugeiconsIcon className="shrink-0" icon={Search01Icon} size={16} />
                            <Combobox.Input
                                aria-label={searchLabel}
                                className="text-app-body text-app-ink placeholder:text-app-muted h-full min-w-0 flex-1 bg-transparent outline-none pointer-coarse:text-base"
                                onKeyDown={keyDown}
                                placeholder={searchLabel}
                                ref={input}
                            />
                        </div>
                        {visible.length === 0 ? (
                            <p className="text-app-body text-app-muted px-2 py-2 text-center">{emptyLabel(needle)}</p>
                        ) : (
                            <Combobox.List className={LIST}>
                                {visible.map((item) => (
                                    <Combobox.Item className={OPTION} key={item.value} value={item}>
                                        {item.icon}
                                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                            <span className="min-w-0 wrap-anywhere whitespace-normal">
                                                {item.label}
                                            </span>
                                            {item.parent && needle !== "" ? (
                                                <span className="text-app-caption text-app-muted min-w-0 wrap-anywhere whitespace-normal">
                                                    {item.parent}
                                                </span>
                                            ) : null}
                                        </span>
                                        {item.value === value ? (
                                            <HugeiconsIcon
                                                className="text-app-tint ms-auto shrink-0"
                                                icon={Tick02Icon}
                                                size={16}
                                            />
                                        ) : null}
                                    </Combobox.Item>
                                ))}
                            </Combobox.List>
                        )}
                    </Combobox.Popup>
                </Combobox.Positioner>
            </Combobox.Portal>
        </Combobox.Root>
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
