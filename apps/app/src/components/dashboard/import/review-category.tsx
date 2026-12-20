import { Cancel01Icon } from "@hugeicons/core-free-icons";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useCategoryLook } from "@/components/dashboard/rules/parts";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useCategoryOptions } from "@/components/dashboard/transactions/entry-form-parts";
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
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import type { CategoryChoice } from "@/lib/import-plan";
import { pickMatches } from "@/lib/pick-match";
import { cn } from "@/lib/utils";

import { usePhoneDialog } from "./dialogs";

const NONE = "none";
const NEW = "new:";

interface Item {
    label: string;
    value: string;
}

const valueOf = (choice: CategoryChoice | null) => {
    if (choice === null) {
        return null;
    }
    if (choice.kind === "existing") {
        return choice.id;
    }
    return choice.kind === "new" ? `${NEW}${choice.name}` : NONE;
};

const choiceOf = (value: string): CategoryChoice => {
    if (value === NONE) {
        return { kind: "none" };
    }
    if (value.startsWith(NEW)) {
        return { kind: "new", name: value.slice(NEW.length) };
    }
    return { id: value, kind: "existing" };
};

function useCategoryItems(choice: CategoryChoice | null, income: boolean, newName: string | null) {
    const { flow } = useIntlayer("dashboard-import");
    const { importing } = useIntlayer("dashboard-import");
    const { review: reviewCopy } = useIntlayer("dashboard-import-review");
    const { ledger } = useDashboard();
    const look = useCategoryLook();
    const options = useCategoryOptions(ledger, income);
    const items: Item[] = options.map((option) => ({ label: option.label, value: option.value }));
    const pending = choice?.kind === "new" ? choice.name : null;
    const candidate = pending ?? newName;
    const offered =
        candidate !== null &&
        candidate !== "" &&
        (pending !== null || !items.some((item) => item.label.toLowerCase() === candidate.toLowerCase()));
    if (offered) {
        items.unshift({ label: `${flow.createCategory.value} ${candidate}`, value: `${NEW}${candidate}` });
    }
    items.push({ label: importing.noCategory.value, value: NONE });
    const current = valueOf(choice);
    if (current !== null && !items.some((item) => item.value === current)) {
        const fallback =
            choice?.kind === "existing"
                ? (look(choice.id)?.name ?? reviewCopy.searchCategories.value)
                : reviewCopy.pickShort.value;
        items.push({ label: fallback, value: current });
    }
    return items;
}

const QUIET_TRIGGER =
    "text-app-body text-app-ink hover:bg-app-hover data-popup-open:bg-app-hover h-auto min-h-11 @min-[40rem]:min-h-8 w-full max-w-full min-w-0 justify-between gap-1 rounded-app-sm px-1 text-start font-normal";
const BULK_TRIGGER =
    "border-app-rule bg-app-input text-app-body text-app-ink hover:bg-app-input data-popup-open:border-app-strong h-app-control w-40 max-w-full min-h-0 max-sm:min-h-11 justify-between gap-2 rounded-app-sm px-3 text-left font-normal shadow-(--shadow-app-panel)";

/**
 * The category picker for review rows and the bulk bar: a quiet borderless combobox trigger on desktop, a
 * bottom drawer on phones. Options are the ledger's real categories for the row's direction plus no category.
 */
export function ReviewCategoryPick({
    choice,
    disabled = false,
    editKey,
    income,
    newName,
    onOpenChange,
    onPick,
    placeholder,
    title,
    variant = "quiet",
}: {
    choice: CategoryChoice | null;
    disabled?: boolean;
    editKey?: string;
    income: boolean;
    newName: string | null;
    onOpenChange?: (open: boolean) => void;
    onPick: (choice: CategoryChoice) => void;
    placeholder?: string;
    /** Drawer heading on phones: the row's merchant, or the bulk action. */
    title: string;
    variant?: "default" | "quiet";
}) {
    const copy = useIntlayer("dashboard-import");
    const { columns } = copy;
    const { review: reviewCopy } = useIntlayer("dashboard-import-review");
    const items = useCategoryItems(choice, income, newName);
    const [query, setQuery] = useState("");
    const [open, setOpen] = useState(false);
    const phone = usePhoneDialog();
    const selectedValue = valueOf(choice);
    const selected = items.find((item) => item.value === selectedValue) ?? null;
    const shown = selected?.label ?? placeholder ?? "";
    const triggerClass = cn(variant === "quiet" ? QUIET_TRIGGER : BULK_TRIGGER, variant === "quiet" && "shadow-none");

    const label = [columns.category.value, title, shown].filter(Boolean).join(", ");
    if (phone) {
        const filtered = items.filter((item) => pickMatches(item, query));
        return (
            <>
                <Button
                    aria-label={label}
                    data-edit={editKey}
                    className={triggerClass}
                    disabled={disabled}
                    onClick={() => {
                        setQuery("");
                        setOpen(true);
                        onOpenChange?.(true);
                    }}
                    type="button"
                    variant={variant === "quiet" ? "ghost" : "outline"}
                >
                    <span className="min-w-0 truncate">{shown}</span>
                    {variant === "quiet" ? (
                        <Glyph className="text-muted-foreground" icon={ArrowDown01Icon} size={14} />
                    ) : null}
                </Button>
                <Drawer
                    onOpenChange={(next) => {
                        setOpen(next);
                        onOpenChange?.(next);
                    }}
                    open={open}
                    showSwipeHandle
                    swipeDirection="down"
                >
                    <DrawerContent className="app-shell bg-app-float text-app-ink border-app-rule rounded-t-app-2xl max-h-[90dvh]">
                        <div className="flex shrink-0 items-center gap-2 px-4 pt-1 pb-3">
                            <DrawerTitle className="text-app-title text-app-ink min-w-0 flex-1 text-left leading-6 font-semibold wrap-anywhere whitespace-normal">
                                {title}
                            </DrawerTitle>
                            <Button
                                aria-label={copy.close.value}
                                className="size-11 flex-none"
                                onClick={() => {
                                    setOpen(false);
                                    onOpenChange?.(false);
                                }}
                                size="icon"
                                type="button"
                                variant="ghost"
                            >
                                <Glyph icon={Cancel01Icon} size={18} />
                            </Button>
                        </div>
                        <div className="shrink-0 px-4 pb-3">
                            <Input
                                aria-label={reviewCopy.searchCategories.value}
                                className="min-h-11"
                                onChange={(event) => setQuery(event.target.value)}
                                placeholder={reviewCopy.searchCategories.value}
                                type="search"
                                value={query}
                            />
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto">
                            {filtered.length === 0 ? (
                                <p className="text-app-label text-muted-foreground px-4 pb-4">
                                    {reviewCopy.noCategories}
                                </p>
                            ) : null}
                            <ul className="px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                                {filtered.map((item) => (
                                    <li key={item.value}>
                                        <button
                                            className="border-app-rule text-app-body text-app-ink flex min-h-11 w-full items-center justify-between gap-3 border-b py-2 text-start"
                                            onClick={() => {
                                                onPick(choiceOf(item.value));
                                                setOpen(false);
                                                onOpenChange?.(false);
                                            }}
                                            type="button"
                                        >
                                            <span className="min-w-0 wrap-anywhere">{item.label}</span>
                                            {item.value === selectedValue ? (
                                                <Glyph icon={Tick02Icon} size={16} />
                                            ) : null}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </DrawerContent>
                </Drawer>
            </>
        );
    }

    if (disabled) {
        if (variant === "quiet") {
            return <span className="text-app-body text-app-ink block min-w-0 truncate px-1">{shown}</span>;
        }
        return (
            <Button className={triggerClass} disabled type="button" variant="outline">
                <span className="min-w-0 truncate">{shown}</span>
            </Button>
        );
    }

    return (
        <Combobox
            autoHighlight
            filter={(option, next) => pickMatches(option, next)}
            inputValue={query}
            isItemEqualToValue={(item, pick) => item.value === pick.value}
            items={items}
            itemToStringLabel={(item) => item.label}
            itemToStringValue={(item) => item.value}
            onInputValueChange={setQuery}
            onOpenChange={(next) => {
                if (!next) {
                    setQuery("");
                }
                onOpenChange?.(next);
            }}
            onValueChange={(next) => {
                if (next) {
                    onPick(choiceOf(next.value));
                }
            }}
            value={selected}
        >
            <ComboboxTrigger
                aria-label={label}
                data-edit={editKey}
                render={
                    <Button
                        className={triggerClass}
                        type="button"
                        variant={variant === "quiet" ? "ghost" : "outline"}
                    />
                }
            >
                <span className="min-w-0 truncate">{shown}</span>
            </ComboboxTrigger>
            <ComboboxContent
                align="start"
                className="flex w-[max(var(--anchor-width),16rem)] max-w-[min(20rem,var(--available-width))] flex-col"
            >
                <ComboboxInput
                    aria-label={reviewCopy.searchCategories.value}
                    placeholder={reviewCopy.searchCategories.value}
                    showTrigger={false}
                />
                <ComboboxEmpty>{reviewCopy.noCategories.value}</ComboboxEmpty>
                <ComboboxList>
                    {(item: Item) => (
                        <ComboboxItem className="min-h-9" key={item.value} value={item}>
                            <span className="min-w-0 wrap-anywhere">{item.label}</span>
                        </ComboboxItem>
                    )}
                </ComboboxList>
            </ComboboxContent>
        </Combobox>
    );
}
