import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { firstAvailableColor, CATEGORY_PALETTE } from "@outlayr/money/category-rules";
import { useOnChange } from "@outlayr/shared/lifecycle";
import { useId, useRef, useState } from "react";
import type { FormEvent, MouseEvent, ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { CATEGORY_ICONS } from "@/components/ledger/category-icons";
import { LookTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import "@/components/ui/close-press";
import { GlassBackdrop } from "@/components/ui/glass";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { popupMotion } from "@/components/ui/popup-motion";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectIcon, SelectItem, SelectTrigger } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { liveCategories } from "@/lib/category-writes";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { SettingsDialogFooter, SettingsDialogFrame } from "../dialog-footer";
import { useDraftGuard, useDirtyGuard } from "../draft-guard";
import { useCategoryDeletePrompt } from "./delete-dialog";
import { categoryProblem, categoryTree, INCOME_COLOR, MAX_EXPENSE_CATEGORIES } from "./model";
import type { Category } from "./model";
import { useCategoryWrites } from "./write";

const ICON_KEYS = [...CATEGORY_ICONS.keys()];
const EMOJI = [
    "🍎",
    "🍞",
    "🥐",
    "🍔",
    "🍕",
    "🌮",
    "🍣",
    "🥗",
    "🍜",
    "🍦",
    "🍰",
    "☕️",
    "🍺",
    "🍷",
    "🥤",
    "🛒",
    "🛍️",
    "👕",
    "👗",
    "👟",
    "👜",
    "💄",
    "💍",
    "🎁",
    "📦",
    "🧾",
    "🚗",
    "🚕",
    "🚌",
    "🚆",
    "🚲",
    "🛵",
    "✈️",
    "⛽️",
    "🅿️",
    "🚢",
    "🧳",
    "🗺️",
    "🏖️",
    "🏝️",
    "🎒",
    "🏠",
    "🏡",
    "🔑",
    "🛋️",
    "🛏️",
    "🚿",
    "🧹",
    "🧺",
    "💡",
    "🔌",
    "🔥",
    "💧",
    "📶",
    "🛠️",
    "🪴",
    "💊",
    "🩺",
    "🏥",
    "🦷",
    "👓",
    "🧘",
    "🏋️",
    "🏃",
    "⚽️",
    "🚴",
    "🧴",
    "💇",
    "🎬",
    "🎮",
    "🎧",
    "🎵",
    "📚",
    "🎨",
    "🎤",
    "🎭",
    "📺",
    "🎲",
    "🎪",
    "📸",
    "💰",
    "💵",
    "💳",
    "🏦",
    "📈",
    "📉",
    "💼",
    "🧑‍💻",
    "🏢",
    "🧮",
    "🪙",
    "🤝",
    "📊",
    "🎓",
    "✏️",
    "🏫",
    "🐶",
    "🐱",
    "🐾",
    "👶",
    "👨‍👩‍👧",
    "❤️",
    "🎉",
    "🎂",
    "⭐️",
    "🌍",
    "☂️",
    "🔔",
    "📱",
    "💻",
    "✉️",
    "❓",
];
const NO_PARENT = "none";
const SYMBOL_GRID = "grid max-h-75 grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-1 overflow-y-auto p-1";

export type EditorTarget = { doc: Category } | { income: boolean; parentId: string | null };

interface CategorySymbol {
    emoji: string | null;
    icon: string | null;
}

function EditorSurface({
    bodyClassName,
    children,
    closeLabel,
    description,
    footer,
    onOpenChange,
    open,
    role = "dialog",
    showCloseButton = true,
    title,
}: {
    bodyClassName?: string;
    children: ReactNode;
    closeLabel: string;
    description?: ReactNode;
    footer: ReactNode;
    onOpenChange: (open: boolean) => void;
    open: boolean;
    role?: "dialog" | "alertdialog";
    showCloseButton?: boolean;
    title: ReactNode;
}) {
    const wide = useViewport({ atLeast: 40 });
    const opener = useRef<HTMLElement | null>(null);
    const restore = () => {
        const from = opener.current;
        opener.current = null;
        if (!from?.isConnected) {
            return null;
        }
        const active = document.activeElement;
        return active === document.body || active?.closest("[data-slot=dialog-content]") ? from : false;
    };
    if (wide) {
        return (
            <SettingsDialogFrame
                bodyClassName={bodyClassName}
                description={description}
                footer={footer}
                onOpenChange={onOpenChange}
                open={open}
                role={role}
                showCloseButton={showCloseButton}
                title={title}
            >
                {children}
            </SettingsDialogFrame>
        );
    }
    return (
        <DialogPrimitive.Root onOpenChange={onOpenChange} open={open}>
            <DialogPrimitive.Portal>
                <DialogPrimitive.Backdrop
                    className="fixed inset-0 z-50 bg-[color-mix(in_srgb,var(--color-app-scrim)_20%,transparent)] transition-opacity duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:opacity-0 data-ending-style:duration-(--duration-app-press) data-ending-style:ease-(--ease-app-exit) data-starting-style:opacity-0 motion-reduce:transition-none"
                    data-slot="sheet-overlay"
                />
                <DialogPrimitive.Popup
                    ref={popupMotion}
                    className="app-shell ph-no-capture bg-app-group text-app-ink border-app-rule fixed inset-x-0 bottom-[var(--app-bottom-bar,0px)] z-50 flex max-h-[92dvh] flex-col overflow-hidden rounded-t-[24px] border-t pb-[env(safe-area-inset-bottom)] shadow-(--shadow-app-dialog) outline-hidden transition-[translate,transform] duration-(--duration-app-dissolve) ease-(--ease-app-slide-soft) data-ending-style:translate-y-[calc(100%+var(--app-bottom-bar,0px))] data-ending-style:duration-(--duration-app-press) data-ending-style:ease-(--ease-app-exit) data-starting-style:translate-y-[calc(100%+var(--app-bottom-bar,0px))] motion-reduce:transition-none"
                    data-slot="dialog-content"
                    finalFocus={restore}
                    onFocusCapture={(event) => {
                        const from = event.relatedTarget;
                        if (
                            opener.current === null &&
                            from instanceof HTMLElement &&
                            !event.currentTarget.contains(from)
                        ) {
                            opener.current = from;
                        }
                    }}
                    role={role}
                >
                    <GlassBackdrop />
                    <OverlayHotkeys>
                        <div className="flex shrink-0 items-start gap-2 px-5 pt-5 pb-2">
                            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                <DialogPrimitive.Title className="text-app-title min-w-0 font-semibold wrap-anywhere">
                                    {title}
                                </DialogPrimitive.Title>
                                {description ? (
                                    <DialogPrimitive.Description className="text-muted-foreground text-app-body text-wrap">
                                        {description}
                                    </DialogPrimitive.Description>
                                ) : null}
                            </div>
                            {showCloseButton ? (
                                <DialogPrimitive.Close
                                    aria-label={closeLabel}
                                    className="text-app-muted bg-app-fill hover:bg-app-hover hover:text-app-ink focus-visible:ring-app-tint/25 grid size-11 place-items-center rounded-full transition-colors outline-none focus-visible:ring-3"
                                    type="button"
                                >
                                    <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                                </DialogPrimitive.Close>
                            ) : null}
                        </div>
                        <div
                            className={cn(
                                "flex min-h-0 flex-1 [scrollbar-width:thin] flex-col gap-4 overflow-y-auto px-5 pt-2 pb-5",
                                bodyClassName
                            )}
                        >
                            {children}
                        </div>
                        <SettingsDialogFooter>{footer}</SettingsDialogFooter>
                    </OverlayHotkeys>
                </DialogPrimitive.Popup>
            </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
    );
}

function SymbolButton({
    color,
    invalid,
    onClick,
    symbol,
}: {
    color: string;
    invalid?: boolean;
    onClick: () => void;
    symbol: CategorySymbol;
}) {
    const copy = useIntlayer("dashboard-categories");
    return (
        <Button
            aria-invalid={invalid || undefined}
            aria-label={copy.symbol.value}
            className="rounded-app-md size-10 shrink-0 border-dashed p-0 max-sm:size-11"
            onClick={onClick}
            size="icon"
            type="button"
            variant="outline"
        >
            {symbol.emoji ? <span className="text-app-title leading-none">{symbol.emoji}</span> : null}
            {symbol.icon ? <LookTile look={{ ...symbol, color }} size="lg" /> : null}
            {symbol.emoji || symbol.icon ? null : <HugeiconsIcon icon={PlusSignIcon} size={20} />}
        </Button>
    );
}

function SymbolDialog({
    color,
    onClose,
    onPick,
    open,
    value,
}: {
    color: string;
    onClose: () => void;
    onPick: (symbol: CategorySymbol) => void;
    open: boolean;
    value: CategorySymbol;
}) {
    const copy = useIntlayer("dashboard-categories");
    const [tab, setTab] = useState<"emoji" | "icons">(value.emoji ? "emoji" : "icons");
    const [query, setQuery] = useState("");
    const needle = query.trim().toLowerCase();
    const keys = needle ? ICON_KEYS.filter((key) => key.toLowerCase().includes(needle)) : ICON_KEYS;
    const closeOnPointer = (event: MouseEvent) => {
        // Arrow keys move the radio selection and must keep the picker open; only a real click finishes.
        if (event.detail > 0) {
            onClose();
        }
    };
    const current = (tab === "icons" ? value.icon : value.emoji) ?? "";
    const itemClass =
        "size-full aspect-square rounded-app-sm border-transparent bg-transparent p-0 focus-visible:ring-app-tint/25 data-checked:border-app-tint data-checked:bg-transparent data-checked:ring-2 data-checked:ring-app-tint/30 [&_[data-slot=radio-group-indicator]]:hidden";
    return (
        <EditorSurface
            closeLabel={copy.close.value}
            footer={
                <>
                    <Button
                        onClick={() => {
                            onPick({ emoji: null, icon: null });
                            onClose();
                        }}
                        type="button"
                        variant="ghost"
                    >
                        {copy.remove}
                    </Button>
                    <Button variant="default" onClick={onClose} type="button">
                        {copy.done}
                    </Button>
                </>
            }
            onOpenChange={(next) => (next ? undefined : onClose())}
            open={open}
            title={copy.symbol}
        >
            <ToggleGroup
                variant="segmented"
                aria-label={copy.symbol.value}
                className="w-full auto-cols-fr grid-flow-col"
                onValueChange={(next) => {
                    const [picked] = next;
                    if (picked === "icons" || picked === "emoji") {
                        setTab(picked);
                    }
                }}
                value={[tab]}
            >
                <ToggleGroupItem className="max-sm:h-11" value="icons">
                    {copy.icons}
                </ToggleGroupItem>
                <ToggleGroupItem className="max-sm:h-11" value="emoji">
                    {copy.emoji}
                </ToggleGroupItem>
            </ToggleGroup>
            {tab === "icons" ? (
                <InputGroup variant="spaced" className="max-sm:h-11">
                    <InputGroupAddon>
                        <HugeiconsIcon icon={Search01Icon} size={15} />
                    </InputGroupAddon>
                    <InputGroupInput
                        aria-label={copy.searchSymbols.value}
                        className="max-sm:text-base"
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder={copy.searchSymbols.value}
                        value={query}
                    />
                </InputGroup>
            ) : null}
            {tab === "icons" && keys.length === 0 ? (
                <output className="text-app-muted text-app-label block py-8 text-center">{copy.noSymbols}</output>
            ) : (
                <RadioGroup
                    aria-label={copy.symbol.value}
                    className={SYMBOL_GRID}
                    onValueChange={(next) => {
                        if (next !== "") {
                            onPick(tab === "icons" ? { emoji: null, icon: next } : { emoji: next, icon: null });
                        }
                    }}
                    value={current}
                >
                    {tab === "icons"
                        ? keys.map((key) => (
                              <RadioGroupItem
                                  aria-label={key}
                                  className={itemClass}
                                  key={key}
                                  onClick={closeOnPointer}
                                  value={key}
                              >
                                  <LookTile look={{ color, emoji: null, icon: key }} />
                              </RadioGroupItem>
                          ))
                        : EMOJI.map((emoji) => (
                              <RadioGroupItem
                                  aria-label={emoji}
                                  className={itemClass}
                                  key={emoji}
                                  onClick={closeOnPointer}
                                  value={emoji}
                              >
                                  <span className="text-app-title leading-none">{emoji}</span>
                              </RadioGroupItem>
                          ))}
                </RadioGroup>
            )}
        </EditorSurface>
    );
}

function ParentField({
    onChange,
    parents,
    value,
}: {
    onChange: (parentId: string | null) => void;
    parents: readonly Category[];
    value: string | null;
}) {
    const copy = useIntlayer("dashboard-categories");
    const id = useId();
    const selected = value === null ? null : (parents.find((row) => row.localId === value) ?? null);
    return (
        <Field className="min-w-0 gap-1.5" data-setting-field="categories.parent">
            <FieldLabel htmlFor={id}>{copy.parent}</FieldLabel>
            <Select
                variant="spacious"
                onValueChange={(next) => onChange(!next || next === NO_PARENT ? null : next)}
                value={value ?? NO_PARENT}
            >
                <SelectTrigger className="w-full max-sm:h-11" id={id}>
                    <span className="min-w-0 flex-1 wrap-anywhere">{selected?.name ?? copy.none}</span>
                    <SelectIcon />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value={NO_PARENT}>{copy.none}</SelectItem>
                    {parents.map((row) => (
                        <SelectItem key={row.localId} value={row.localId}>
                            {row.name}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </Field>
    );
}

function ColorField({ onPick, value }: { onPick: (hex: string) => void; value: string }) {
    const copy = useIntlayer("dashboard-categories");
    return (
        <Field className="min-w-0 gap-1.5" data-setting-field="categories.color">
            <FieldLabel>{copy.color}</FieldLabel>
            <RadioGroup
                aria-label={copy.color.value}
                className="flex flex-row flex-wrap items-center gap-2"
                onValueChange={onPick}
                value={value}
            >
                {CATEGORY_PALETTE.map((hex) => (
                    <RadioGroupItem
                        aria-label={hex}
                        className="data-checked:outline-app-tint size-7 rounded-full border-transparent p-0 data-checked:outline-2 data-checked:outline-offset-2 [&_[data-slot=radio-group-indicator]]:hidden"
                        key={hex}
                        style={{ backgroundColor: hex }}
                        value={hex}
                    />
                ))}
            </RadioGroup>
        </Field>
    );
}

function resolvedColor({
    doc,
    income,
    live,
    parent,
    picked,
}: {
    doc: Category | null;
    income: boolean;
    live: readonly Category[];
    parent: Category | null;
    picked: string | null;
}) {
    if (income) {
        return doc?.color ?? INCOME_COLOR;
    }
    const used = new Set(
        live.flatMap((row) => (!row.income && row.color && row.localId !== doc?.localId ? [row.color] : []))
    );
    return parent?.color ?? picked ?? firstAvailableColor(used);
}

function editorMode(doc: Category | null, startParent: string | null, forcedIncome: boolean) {
    if (doc) {
        return doc.parentId === null ? "editCategory" : "editSubcategory";
    }
    if (startParent !== null) {
        return "newSubcategory";
    }
    return forcedIncome ? "newIncome" : "newCategory";
}

function hasNameProblem(problem: ReturnType<typeof categoryProblem>) {
    return (
        problem === "missingName" || problem === "duplicateName" || problem === "duplicate" || problem === "incomplete"
    );
}

function hasSymbolProblem(problem: ReturnType<typeof categoryProblem>) {
    return (
        problem === "missingIcon" ||
        problem === "duplicateIcon" ||
        problem === "duplicateEmoji" ||
        problem === "duplicate"
    );
}

function editorSeed(target: EditorTarget, live: readonly Category[]) {
    const doc = "doc" in target ? target.doc : null;
    const start = doc ?? target;
    const startParent = "parentId" in start ? start.parentId : null;
    const startIncome = "income" in start && start.income;
    const expenseCount = live.filter((row) => !row.income).length;
    return { doc, expenseCount, startIncome, startParent };
}

function editorDirty({
    doc,
    formIncome,
    forcedIncome,
    name,
    parentId,
    picked,
    startIncome,
    startParent,
    symbol,
}: {
    doc: Category | null;
    formIncome: boolean;
    forcedIncome: boolean;
    name: string;
    parentId: string | null;
    picked: string | null;
    startIncome: boolean;
    startParent: string | null;
    symbol: CategorySymbol;
}) {
    return (
        name !== (doc?.name ?? "") ||
        symbol.emoji !== (doc?.emoji ?? null) ||
        symbol.icon !== (doc?.icon ?? null) ||
        formIncome !== (startIncome || forcedIncome) ||
        parentId !== startParent ||
        picked !== (doc?.color ?? null)
    );
}

function useEditorValues(target: EditorTarget, open: boolean) {
    const { ledger } = useDashboard();
    const rows = ledger.books.categories;
    const live = liveCategories(rows);
    const { doc, expenseCount, startIncome, startParent } = editorSeed(target, live);
    const [openedAtLimit] = useState(expenseCount >= MAX_EXPENSE_CATEGORIES);
    const forcedIncome = !doc && startParent === null && openedAtLimit;

    const [name, setName] = useState(doc?.name ?? "");
    const [symbol, setSymbol] = useState<CategorySymbol>({ emoji: doc?.emoji ?? null, icon: doc?.icon ?? null });
    const [formIncome, setIncome] = useState(startIncome || forcedIncome);
    const [parentId, setParentId] = useState(startParent);
    const [picked, setPicked] = useState(doc?.color ?? null);

    const parent = live.find((row) => row.localId === parentId) ?? null;
    const income = parent ? parent.income : formIncome;
    const color = resolvedColor({ doc, income, live, parent, picked });
    const children = doc ? live.filter((row) => row.parentId === doc.localId) : [];
    const parents = categoryTree(rows, income).filter((row) => row.localId !== doc?.localId);
    const isLast = doc ? live.filter((row) => row.income === doc.income).length <= 1 : false;
    const dirty = editorDirty({
        doc,
        formIncome,
        forcedIncome,
        name,
        parentId,
        picked,
        startIncome,
        startParent,
        symbol,
    });
    useDirtyGuard({ dirty: open && dirty, field: "categories.name", name: name.trim() || doc?.name || undefined });

    return {
        children,
        color,
        doc,
        expenseCount,
        forcedIncome,
        formIncome,
        hasChildren: children.length > 0,
        income,
        isLast,
        live,
        name,
        parent,
        parentId,
        parents,
        picked,
        rows,
        setName,
        setIncome,
        setParentId,
        setPicked,
        setSymbol,
        startParent,
        symbol,
    };
}

function useEditorSubmit({
    color,
    doc,
    hasChildren,
    income,
    name,
    parent,
    problemSet,
    rows,
    symbol,
    onClose,
    onFailure,
}: {
    color: string;
    doc: Category | null;
    hasChildren: boolean;
    income: boolean;
    name: string;
    parent: Category | null;
    problemSet: (problem: ReturnType<typeof categoryProblem>) => void;
    rows: readonly Category[];
    symbol: CategorySymbol;
    onClose: () => void;
    onFailure: () => void;
}) {
    const writes = useCategoryWrites();
    return (event: FormEvent) => {
        event.preventDefault();
        const found = categoryProblem(rows, { ...symbol, income, name }, doc);
        problemSet(found);
        if (found) {
            return;
        }
        const draft = {
            ...symbol,
            color,
            income,
            name,
            parentId: hasChildren ? null : (parent?.localId ?? null),
            preset: doc?.preset ?? null,
        };
        const done = doc ? writes.update(doc, draft, true) : writes.add(draft, true).done;
        onClose();
        void done.then((ok) => {
            if (!ok) {
                onFailure();
            }
        });
    };
}

function EditorNameField({
    color,
    formId,
    name,
    onChange,
    onOpenSymbols,
    problem,
    symbol,
}: {
    color: string;
    formId: string;
    name: string;
    onChange: (value: string) => void;
    onOpenSymbols: () => void;
    problem: ReturnType<typeof categoryProblem>;
    symbol: CategorySymbol;
}) {
    const copy = useIntlayer("dashboard-categories");
    return (
        <Field
            className="min-w-0 gap-1.5"
            data-setting-field="categories.name"
            data-invalid={problem !== null || undefined}
        >
            <FieldLabel htmlFor={`${formId}-name`}>{copy.name}</FieldLabel>
            <div className="flex items-start gap-2">
                <span className="inline-flex" data-setting-field="categories.symbol">
                    <SymbolButton
                        color={color}
                        invalid={hasSymbolProblem(problem)}
                        onClick={onOpenSymbols}
                        symbol={symbol}
                    />
                </span>
                <Input
                    aria-invalid={hasNameProblem(problem) || undefined}
                    autoFocus
                    className="max-sm:h-11 max-sm:text-base"
                    id={`${formId}-name`}
                    name="name"
                    onChange={(event) => onChange(event.target.value)}
                    value={name}
                />
            </div>
            {problem ? <FieldError className="text-app-label">{copy.problems[problem]}</FieldError> : null}
        </Field>
    );
}

function EditorTypeField({ income, onIncome }: { income: boolean; onIncome: (income: boolean) => void }) {
    const copy = useIntlayer("dashboard-categories");
    return (
        <Field className="min-w-0 gap-1.5" data-setting-field="categories.type">
            <FieldLabel>{copy.type}</FieldLabel>
            <ToggleGroup
                variant="segmented"
                aria-label={copy.type.value}
                className="w-full auto-cols-fr grid-flow-col"
                onValueChange={(next) => {
                    const [value] = next;
                    if (value === "expense" || value === "income") {
                        onIncome(value === "income");
                    }
                }}
                value={[income ? "income" : "expense"]}
            >
                <ToggleGroupItem className="max-sm:h-11" value="expense">
                    {copy.expense}
                </ToggleGroupItem>
                <ToggleGroupItem className="max-sm:h-11" value="income">
                    {copy.income}
                </ToggleGroupItem>
            </ToggleGroup>
        </Field>
    );
}

function EditorDeleteRow({
    buttonRef,
    childLabel,
    onDelete,
}: {
    buttonRef?: RefObject<HTMLButtonElement | null>;
    childLabel: ReactNode;
    onDelete: (() => void) | null;
}) {
    const copy = useIntlayer("dashboard-categories");
    if (onDelete === null) {
        return null;
    }
    return (
        <div className="border-app-rule flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <Button onClick={onDelete} ref={buttonRef} size="sm" type="button" variant="destructive">
                {copy.delete}
            </Button>
            {childLabel}
        </div>
    );
}

function CategoryEditorBody({
    onClose: close,
    open: requested,
    target,
}: {
    onClose: () => void;
    open: boolean;
    target: EditorTarget;
}) {
    const copy = useIntlayer("dashboard-categories");
    const settings = useIntlayer("dashboard-settings");
    const draftGuard = useDraftGuard();
    const formId = useId();
    // The closed editor keeps its draft until a new target replaces it.
    const [failed, setFailed] = useState(false);
    const open = requested || failed;
    const onClose = () => {
        setFailed(false);
        close();
    };
    const values = useEditorValues(target, open);
    const [picking, setPicking] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [stepDir, setStepDir] = useState<"next" | "prev" | undefined>(undefined);
    const deleteOpenerRef = useRef<HTMLButtonElement>(null);
    const backFromDelete = () => {
        setStepDir("prev");
        setDeleting(false);
    };
    const deleteStep = useCategoryDeletePrompt({
        id: deleting && values.doc ? values.doc.localId : null,
        onClose: backFromDelete,
        onDeleted: onClose,
    });
    const confirming = deleteStep !== null;
    useOnChange([confirming], () => {
        if (confirming) {
            deleteStep?.cancelRef.current?.focus();
        } else {
            deleteOpenerRef.current?.focus();
        }
    });
    const openDelete = () => {
        setStepDir("next");
        setDeleting(true);
    };
    const [problem, setProblem] = useState<ReturnType<typeof categoryProblem>>(null);
    const submit = useEditorSubmit({
        color: values.color,
        doc: values.doc,
        hasChildren: values.hasChildren,
        income: values.income,
        name: values.name,
        parent: values.parent,
        problemSet: setProblem,
        rows: values.rows,
        symbol: values.symbol,
        onClose,
        onFailure: () => setFailed(true),
    });

    const mode = editorMode(values.doc, values.startParent, values.forcedIncome);
    const titles = {
        editCategory: copy.editCategory,
        editSubcategory: copy.editSubcategory,
        newCategory: copy.newCategory,
        newIncome: copy.newIncome,
        newSubcategory: copy.newSubcategory,
    };
    let submitLabel: ReactNode = copy.add;
    if (values.doc) {
        submitLabel = copy.save;
    } else if (values.startParent !== null) {
        submitLabel = copy.addSub;
    }
    let childLabel: ReactNode = null;
    if (values.children.length === 1) {
        childLabel = settings.frame.subcategoryOne;
    } else if (values.children.length > 1) {
        childLabel = settings.frame.subcategoryMany({ count: String(values.children.length) });
    }
    const requestClose = () => {
        draftGuard.guard(onClose);
    };
    const showType = !values.forcedIncome && values.startParent === null && !values.doc;
    const formFooter = (
        <>
            <Button onClick={onClose} type="button" variant="ghost">
                {copy.cancel}
            </Button>
            <Button variant="default" form={formId} type="submit">
                {submitLabel}
            </Button>
        </>
    );

    return (
        <>
            <EditorSurface
                bodyClassName={deleteStep !== null && deleteStep.children === null ? "hidden!" : undefined}
                closeLabel={copy.close.value}
                description={
                    deleteStep ? (
                        <span className="app-step-in block" data-step={stepDir ?? "next"}>
                            {deleteStep.description}
                        </span>
                    ) : undefined
                }
                footer={deleteStep ? deleteStep.footer : formFooter}
                onOpenChange={(next) => {
                    if (next) {
                        return;
                    }
                    if (deleteStep) {
                        backFromDelete();
                        return;
                    }
                    requestClose();
                }}
                open={open}
                role={deleteStep ? "alertdialog" : "dialog"}
                showCloseButton={deleteStep === null}
                title={deleteStep ? deleteStep.title : titles[mode]}
            >
                <div
                    className={cn(
                        deleteStep ? "hidden" : "flex min-w-0 flex-col",
                        deleteStep === null && stepDir === "prev" && "app-step-in"
                    )}
                    data-step={stepDir}
                >
                    <form className="flex flex-col gap-4" id={formId} noValidate onSubmit={submit}>
                        {values.forcedIncome ? (
                            <p className="text-app-muted text-app-label">
                                {copy.atLimit({ max: MAX_EXPENSE_CATEGORIES, used: values.expenseCount })}
                            </p>
                        ) : null}
                        <FieldGroup className="gap-4">
                            <EditorNameField
                                color={values.color}
                                formId={formId}
                                name={values.name}
                                onChange={values.setName}
                                onOpenSymbols={() => setPicking(true)}
                                problem={problem}
                                symbol={values.symbol}
                            />
                            {showType ? (
                                <EditorTypeField
                                    income={values.income}
                                    onIncome={(next) => {
                                        values.setIncome(next);
                                        values.setParentId(null);
                                    }}
                                />
                            ) : null}
                            {values.hasChildren || values.forcedIncome ? null : (
                                <ParentField
                                    onChange={values.setParentId}
                                    parents={values.parents}
                                    value={values.parentId}
                                />
                            )}
                            {values.parent ? (
                                <p className="text-app-muted text-app-label wrap-anywhere">
                                    {copy.inheritsColor({ parent: values.parent.name ?? "" })}
                                </p>
                            ) : null}
                            {values.income || values.parent ? null : (
                                <ColorField onPick={values.setPicked} value={values.color} />
                            )}
                        </FieldGroup>
                        {failed ? <FormError>{copy.failed}</FormError> : null}
                        <EditorDeleteRow
                            buttonRef={deleteOpenerRef}
                            childLabel={childLabel}
                            onDelete={values.doc && !values.isLast ? openDelete : null}
                        />
                    </form>
                </div>
                {deleteStep?.children ?? null}
            </EditorSurface>
            <SymbolDialog
                color={values.color}
                onClose={() => setPicking(false)}
                onPick={values.setSymbol}
                open={picking}
                value={values.symbol}
            />
        </>
    );
}

export function CategoryEditor({
    onClose,
    open,
    target,
}: {
    onClose: () => void;
    open: boolean;
    target: EditorTarget | null;
}) {
    const [seenOpen, setSeenOpen] = useState(open);
    const [round, setRound] = useState(0);
    if (open && !seenOpen) {
        setSeenOpen(true);
        setRound((count) => count + 1);
    }
    if (!open && seenOpen) {
        setSeenOpen(false);
    }
    if (target === null) {
        return null;
    }
    return <CategoryEditorBody key={round} onClose={onClose} open={open} target={target} />;
}
