import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import HashtagIcon from "@hugeicons/core-free-icons/HashtagIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Store01Icon from "@hugeicons/core-free-icons/Store01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import UserMultipleIcon from "@hugeicons/core-free-icons/UserMultipleIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { currencyDisplayFor, decimalsFor } from "@outlayr/money/currency";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { categoryChoices } from "@/components/dashboard/home/model";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { toggledAccounts } from "@/components/dashboard/shell/filters";
import { MerchantTile } from "@/components/ledger/tiles";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { highlightList } from "@/components/ui/popup-motion";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { parseAmount } from "@/lib/account-writes";
import { entriesOnly, openAccounts } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { NO_TAG } from "./options";
import { merchantParam } from "./search";
import type { PageQuery, SearchPatch } from "./search";

const ROW = "grid min-w-0 grid-cols-[minmax(5.5rem,1fr)_minmax(0,1.6fr)] items-center gap-3 py-1";
const LABEL = "text-muted-foreground text-app-label";
const SELECT =
    "border-app-edge bg-app-input text-app-label text-app-ink focus-visible:ring-app-tint flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-app-sm border px-2.5 text-start outline-none focus-visible:ring-2";
const LIST = "dash-menu-list flex max-h-72 flex-col gap-0.5 overflow-y-auto";
const OPTION =
    "hover:bg-app-hover focus-visible:bg-app-hover rounded-app-sm text-app-label flex min-h-8 w-full min-w-0 items-center gap-2 px-2 py-1 text-start outline-none";

function Trigger({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <PopoverTrigger className={cn(SELECT, className)} type="button">
            <span className="min-w-0 flex-1 truncate">{children}</span>
            <HugeiconsIcon
                aria-hidden
                className="text-muted-foreground shrink-0"
                icon={ArrowDown01Icon}
                size={13}
                strokeWidth={2}
            />
        </PopoverTrigger>
    );
}

function FilterRow({ children, label }: { children: ReactNode; label: string }) {
    return (
        <div className={ROW}>
            <span className={LABEL}>{label}</span>
            {children}
        </div>
    );
}

interface PickOption {
    count: number;
    id: string;
    imageUrl?: string;
    name: string;
}
export type { PickOption };

interface PickRowProps {
    icon: IconSvgElement;
    label: string;
    onChange: (ids: readonly string[]) => void;
    options: readonly PickOption[];
    picked: readonly string[];
    renderTile?: (option: PickOption) => ReactNode;
    searchLabel: string;
    allLabel: string;
}

function PickRow({ allLabel, icon, label, onChange, options, picked, renderTile, searchLabel }: PickRowProps) {
    const [needle, setNeedle] = useState("");
    const query = needle.trim().toLocaleLowerCase();
    const shown = options.filter((option) => option.name.toLocaleLowerCase().includes(query));
    const labelOf = () => {
        if (picked.length === 0) {
            return allLabel;
        }
        if (picked.length === 1) {
            return options.find((option) => option.id === picked[0])?.name ?? allLabel;
        }
        return `${picked.length} · ${label}`;
    };
    const toggle = (id: string) => {
        onChange(picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id]);
    };
    return (
        <FilterRow label={label}>
            <Popover onOpenChange={(open) => (open ? null : setNeedle(""))}>
                <Trigger>{labelOf()}</Trigger>
                <PopoverContent align="start" className="w-72 p-1.5" sideOffset={6}>
                    <InputGroup variant="panel">
                        <InputGroupAddon>
                            <HugeiconsIcon icon={Search01Icon} size={15} strokeWidth={2} />
                        </InputGroupAddon>
                        <InputGroupInput
                            aria-label={searchLabel}
                            onChange={(event) => setNeedle(event.target.value)}
                            onKeyDown={(event) => {
                                if (event.key !== "Escape" && event.key !== "ArrowDown" && event.key !== "ArrowUp") {
                                    event.stopPropagation();
                                }
                            }}
                            placeholder={searchLabel}
                            value={needle}
                        />
                    </InputGroup>
                    <div ref={highlightList} data-buttons="all" className={LIST}>
                        <button
                            aria-pressed={picked.length === 0}
                            className={OPTION}
                            onClick={() => onChange([])}
                            type="button"
                        >
                            <HugeiconsIcon className="text-muted-foreground shrink-0" icon={icon} size={15} />
                            <span className="min-w-0 flex-1">{allLabel}</span>
                            {picked.length === 0 ? (
                                <HugeiconsIcon className="text-app-tint shrink-0" icon={Tick02Icon} size={14} />
                            ) : null}
                        </button>
                        <Separator className="bg-app-rule" />
                        {shown.map((option) => {
                            const on = picked.includes(option.id);
                            return (
                                <button
                                    aria-pressed={on}
                                    className={OPTION}
                                    key={option.id}
                                    onClick={() => toggle(option.id)}
                                    type="button"
                                >
                                    {renderTile ? renderTile(option) : null}
                                    <span className="min-w-0 flex-1 wrap-anywhere">{option.name}</span>
                                    {on ? (
                                        <HugeiconsIcon className="text-app-tint shrink-0" icon={Tick02Icon} size={14} />
                                    ) : null}
                                </button>
                            );
                        })}
                    </div>
                </PopoverContent>
            </Popover>
        </FilterRow>
    );
}

function useAllLabels() {
    const { filters: copy } = useIntlayer("dashboard-home");
    return {
        allAccounts: copy.allAccounts.value,
        allCategories: copy.allCategories.value,
        accountsCount: (count: number) => copy.accountsCount({ count }).value,
        categoriesCount: (count: number) => copy.categoriesCount({ count }).value,
    };
}

export function AccountRow({ inline = false }: { inline?: boolean }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { filters: copy } = useIntlayer("dashboard");
    const labels = useAllLabels();
    const accounts = openAccounts(ledger.books);
    if (accounts.length < 2) {
        return null;
    }
    const named = filters.accounts.length === 1 ? ledger.accounts.get(filters.accounts[0] ?? "")?.name : undefined;
    const label =
        named ?? (filters.accounts.length > 0 ? labels.accountsCount(filters.accounts.length) : labels.allAccounts);
    const picker = (
        <Popover>
            <Trigger className={inline ? "bg-background hidden w-auto max-w-48 gap-3 md:flex" : undefined}>
                {label}
            </Trigger>
            <PopoverContent align="start" className="w-72 p-1.5" sideOffset={6}>
                <div ref={highlightList} data-buttons="all" className={LIST}>
                    <button
                        aria-pressed={filters.accounts.length === 0}
                        className={OPTION}
                        onClick={() => setFilters({ accounts: [] })}
                        type="button"
                    >
                        <span className="min-w-0 flex-1">{labels.allAccounts}</span>
                        {filters.accounts.length === 0 ? (
                            <HugeiconsIcon className="text-app-tint shrink-0" icon={Tick02Icon} size={14} />
                        ) : null}
                    </button>
                    <Separator className="bg-app-rule" />
                    {accounts.map((account) => {
                        const on = filters.accounts.includes(account.localId);
                        return (
                            <button
                                aria-pressed={on}
                                className={OPTION}
                                key={account.localId}
                                onClick={() =>
                                    setFilters({
                                        accounts: toggledAccounts(filters.accounts, account.localId),
                                    })
                                }
                                type="button"
                            >
                                <span className="min-w-0 flex-1 wrap-anywhere">{account.name}</span>
                                {on ? (
                                    <HugeiconsIcon className="text-app-tint shrink-0" icon={Tick02Icon} size={14} />
                                ) : null}
                            </button>
                        );
                    })}
                </div>
            </PopoverContent>
        </Popover>
    );
    return inline ? picker : <FilterRow label={copy.accountsChip.value}>{picker}</FilterRow>;
}

function CategoryRow() {
    const { filters, ledger, setFilters } = useDashboard();
    const { filters: copy } = useIntlayer("dashboard");
    const labels = useAllLabels();
    // The page lists entries on their own day, so it offers the categories those have.
    const entries = entriesOnly(ledger);
    const choices = categoryChoices(entries, filters.range, { accounts: filters.accounts }, filters.categories);
    const options = [...choices.recent, ...choices.all];
    const picked = filters.categories;
    const named = picked.length === 1 ? ledger.categories.get(picked[0] ?? "")?.name : undefined;
    const label = named ?? (picked.length > 0 ? labels.categoriesCount(picked.length) : labels.allCategories);
    const toggle = (id: string) => {
        setFilters({ categories: picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id] });
    };
    return (
        <FilterRow label={copy.categoryChip.value}>
            <Popover>
                <Trigger>{label}</Trigger>
                <PopoverContent align="start" className="w-72 p-1.5" sideOffset={6}>
                    <div ref={highlightList} data-buttons="all" className={LIST}>
                        <button
                            aria-pressed={picked.length === 0}
                            className={OPTION}
                            onClick={() => setFilters({ categories: [] })}
                            type="button"
                        >
                            <span className="min-w-0 flex-1">{labels.allCategories}</span>
                            {picked.length === 0 ? (
                                <HugeiconsIcon className="text-app-tint shrink-0" icon={Tick02Icon} size={14} />
                            ) : null}
                        </button>
                        <Separator className="bg-app-rule" />
                        {options.map((category) => {
                            const on = picked.includes(category.id);
                            return (
                                <button
                                    aria-pressed={on}
                                    className={OPTION}
                                    key={category.id}
                                    onClick={() => toggle(category.id)}
                                    type="button"
                                >
                                    <span
                                        aria-hidden
                                        className="size-2 shrink-0 rounded-full"
                                        style={{ backgroundColor: category.color }}
                                    />
                                    <span className="min-w-0 flex-1 wrap-anywhere">{category.name}</span>
                                    {on ? (
                                        <HugeiconsIcon className="text-app-tint shrink-0" icon={Tick02Icon} size={14} />
                                    ) : null}
                                </button>
                            );
                        })}
                    </div>
                </PopoverContent>
            </Popover>
        </FilterRow>
    );
}

type AmountMode = "between" | "over" | "under";

function AmountRow({ query, setSearch }: { query: PageQuery; setSearch: (patch: SearchPatch) => void }) {
    const { ledger } = useDashboard();
    const { filters: words } = useIntlayer("dashboard-ledger");
    const { filters: copy } = useIntlayer("dashboard");
    const amountLabel = useAmountLabel();
    const on = query.min !== null || query.max !== null;
    const initialMode = (): AmountMode => {
        if (query.min !== null && query.max !== null) {
            return "between";
        }
        return query.min === null ? "under" : "over";
    };
    const [mode, setMode] = useState<AmountMode>(initialMode);
    const [minText, setMinText] = useState(query.min === null ? "" : String(query.min));
    const [maxText, setMaxText] = useState(query.max === null ? "" : String(query.max));
    const [open, setOpen] = useState(false);
    const decimals = decimalsFor(ledger.currency);
    const amountOf = (text: string) => (text.trim() === "" ? null : parseAmount(text, decimals));
    const min = mode === "under" ? null : amountOf(minText);
    const max = mode === "over" ? null : amountOf(maxText);
    const crossed = min !== null && max !== null && max <= min;
    const ready = !crossed && (min !== null || max !== null);
    const field = (key: "max" | "min") => (
        <label className="flex min-w-0 flex-col gap-1">
            {mode === "between" ? <span className={LABEL}>{words[key]}</span> : null}
            <InputGroup variant="panel">
                <InputGroupAddon className="text-muted-foreground font-mono">
                    {currencyDisplayFor(ledger.currency).symbol}
                </InputGroupAddon>
                <InputGroupInput
                    aria-invalid={(key === "max" && crossed) || undefined}
                    aria-label={words[key].value}
                    className="font-mono tabular-nums"
                    inputMode="decimal"
                    onChange={(event) => (key === "min" ? setMinText : setMaxText)(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key !== "Escape") {
                            event.stopPropagation();
                        }
                    }}
                    value={key === "min" ? minText : maxText}
                />
            </InputGroup>
        </label>
    );
    return (
        <FilterRow label={words.amount.value}>
            <Popover
                onOpenChange={(next) => {
                    setOpen(next);
                    if (next) {
                        setMode(initialMode());
                        setMinText(query.min === null ? "" : String(query.min));
                        setMaxText(query.max === null ? "" : String(query.max));
                    }
                }}
                open={open}
            >
                <Trigger>{on ? amountLabel(query) : words.amount.value}</Trigger>
                <PopoverContent align="start" className="w-72" sideOffset={6}>
                    <form
                        className="flex flex-col gap-3"
                        onSubmit={(event) => {
                            event.preventDefault();
                            if (ready) {
                                setSearch({
                                    max: max === null ? null : String(max),
                                    min: min === null ? null : String(min),
                                });
                                setOpen(false);
                            }
                        }}
                    >
                        <Tabs
                            onValueChange={(value) => {
                                if (value !== null) {
                                    setMode(value);
                                }
                            }}
                            value={mode}
                        >
                            <TabsList className="bg-app-rail w-full gap-0.5 group-data-horizontal/tabs:h-auto">
                                <TabsTrigger className="text-app-label h-7 flex-1 px-2.5" value="under">
                                    {words.under}
                                </TabsTrigger>
                                <TabsTrigger className="text-app-label h-7 flex-1 px-2.5" value="over">
                                    {words.over}
                                </TabsTrigger>
                                <TabsTrigger className="text-app-label h-7 flex-1 px-2.5" value="between">
                                    {words.between}
                                </TabsTrigger>
                            </TabsList>
                        </Tabs>
                        {mode === "between" ? (
                            <div className="grid grid-cols-2 gap-2">
                                {field("min")}
                                {field("max")}
                            </div>
                        ) : (
                            field(mode === "under" ? "max" : "min")
                        )}
                        {crossed ? <p className="text-destructive text-app-label">{words.maxBelowMin}</p> : null}
                        <div className="flex justify-end gap-2">
                            {on ? (
                                <Button
                                    onClick={() => {
                                        setSearch({ max: null, min: null });
                                        setOpen(false);
                                    }}
                                    size="default"
                                    type="button"
                                    variant="ghost"
                                >
                                    {copy.clear}
                                </Button>
                            ) : null}
                            <Button disabled={!ready} look="panel" size="sm" type="submit">
                                {words.apply}
                            </Button>
                        </div>
                    </form>
                </PopoverContent>
            </Popover>
        </FilterRow>
    );
}

export interface FilterPanelProps {
    by: readonly string[];
    byMerchant: boolean;
    merchants: readonly PickOption[];
    onByMerchantChange: (enabled: boolean) => void;
    onDone: () => void;
    people: readonly PickOption[];
    query: PageQuery;
    setSearch: (patch: SearchPatch, options?: { replace?: boolean }) => void;
    tags: readonly PickOption[];
    transfers: boolean;
}

export function FilterPanel({
    by,
    byMerchant,
    merchants,
    onByMerchantChange,
    onDone,
    people,
    query,
    setSearch,
    tags,
    transfers,
}: FilterPanelProps) {
    const { columns, filters: words } = useIntlayer("dashboard-ledger");
    const { setFilters } = useDashboard();
    const clearAll = () => {
        setFilters({ accounts: [], categories: [] });
        setSearch({
            batch: null,
            accounts: null,
            by: null,
            category: null,
            group: null,
            max: null,
            merchant: null,
            min: null,
            tags: null,
        });
    };
    return (
        <div className="flex min-w-0 flex-col" id="ledger-filters">
            <div className="flex flex-col">
                <AccountRow />
                {transfers ? null : <CategoryRow />}
                {transfers ? null : (
                    <PickRow
                        allLabel={words.all.value}
                        icon={Store01Icon}
                        label={words.merchant.value}
                        onChange={(ids) => setSearch({ merchant: merchantParam(ids) })}
                        options={merchants}
                        picked={query.merchants}
                        renderTile={(option) => (
                            <MerchantTile imageUrl={option.imageUrl} name={option.name} size="xs" />
                        )}
                        searchLabel={words.searchMerchants.value}
                    />
                )}
                {people.length > 1 ? (
                    <PickRow
                        allLabel={words.all.value}
                        icon={UserMultipleIcon}
                        label={words.loggedBy.value}
                        onChange={(ids) => setSearch({ by: ids.length === 0 ? null : ids.join(",") })}
                        options={people}
                        picked={by}
                        renderTile={(option) => <Avatar name={option.name} size={24} />}
                        searchLabel={words.searchPeople.value}
                    />
                ) : null}
                {transfers ? null : (
                    <PickRow
                        allLabel={words.all.value}
                        icon={HashtagIcon}
                        label={words.tag.value}
                        onChange={(ids) => setSearch({ tags: ids.length === 0 ? null : ids.join(",") })}
                        options={tags}
                        picked={query.tags}
                        renderTile={(option) => (
                            <span className="text-muted-foreground w-3 shrink-0 font-mono">
                                {option.id === NO_TAG ? "∅" : "#"}
                            </span>
                        )}
                        searchLabel={words.searchTags.value}
                    />
                )}
                <AmountRow query={query} setSearch={setSearch} />
                <div className={ROW}>
                    <span className={LABEL}>{columns.byMerchant.value}</span>
                    <div className="flex min-h-9 items-center gap-2">
                        <Switch
                            aria-label={columns.byMerchant.value}
                            checked={byMerchant}
                            onCheckedChange={onByMerchantChange}
                        />
                    </div>
                </div>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 border-t pt-3">
                <Button onClick={clearAll} size="default" type="button" variant="ghost">
                    {words.clearAll}
                </Button>
                <Button className="max-sm:h-11" look="panel" onClick={onDone} size="sm">
                    {words.apply}
                </Button>
            </div>
        </div>
    );
}

export function useAmountLabel() {
    const { ledger } = useDashboard();
    const { filters: words } = useIntlayer("dashboard-ledger");
    const { money } = useDisplayFormat();
    return ({ max, min }: Pick<PageQuery, "max" | "min">) => {
        if (min !== null && max !== null) {
            return words.amountBetween({ max: money(max, ledger.currency), min: money(min, ledger.currency) }).value;
        }
        if (min !== null) {
            return words.amountOver({ amount: money(min, ledger.currency) }).value;
        }
        return max === null ? "" : words.amountUnder({ amount: money(max, ledger.currency) }).value;
    };
}
