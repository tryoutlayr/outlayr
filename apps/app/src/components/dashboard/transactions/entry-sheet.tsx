import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import Link01Icon from "@hugeicons/core-free-icons/Link01Icon";
import MagicWand01Icon from "@hugeicons/core-free-icons/MagicWand01Icon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import PencilEdit02Icon from "@hugeicons/core-free-icons/PencilEdit02Icon";
import Store01Icon from "@hugeicons/core-free-icons/Store01Icon";
import TickDouble02Icon from "@hugeicons/core-free-icons/TickDouble02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { accountLook } from "@outlayr/money/ledger-log";
import { useEventListener, useOnMount, useTimers } from "@outlayr/shared/lifecycle";
import { Link } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import { Sheet } from "panelui-web/sheet";
import { useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AccountTile, FeeTile, MerchantTile } from "@/components/ledger/tiles";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { IconButton } from "@/components/ui/icon-button";
import { MenuContent } from "@/components/ui/menu-content";
import { SheetContent } from "@/components/ui/sheet-content";
import { SheetRow } from "@/components/ui/sheet-row";
import { editableDoc } from "@/lib/bulk-writes";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";

import { catalogOf } from "../home/catalog";
import { timeOfDay, useCategoryName, useDateFormat } from "../home/format";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import { useWide } from "../insights/use-wide";
import { EntryEditor, useRepeatNames } from "./entry-form";
import { EntryRecord } from "./entry-record";
import { installmentTags, tally, transferMoves } from "./model";
import { useRowWrites } from "./row-actions";
import { RuleDialog } from "./rule-dialog";
import { IME_KEY_CODE } from "./tag-picker";
import { TransferEditor } from "./transfer-editor";
import { TransferImpact } from "./transfer-impact";
import { useWeekday } from "./use-day-title";

const ISO_CURRENCY = /^[A-Z]{3,4}$/u;
const HUSHED_TARGETS =
    "input, textarea, select, [contenteditable=true], [role=listbox], [role=menu], [data-slot=popover]";

function Line({ children, label, onPress }: { children: ReactNode; label: ReactNode; onPress?: () => void }) {
    return (
        <SheetRow
            className="min-h-10 border-b-0"
            label={label}
            onPress={onPress}
            valueClassName="flex items-center justify-end gap-2 text-right wrap-anywhere"
        >
            {children}
        </SheetRow>
    );
}

function Kbd({ children }: { children: ReactNode }) {
    return (
        <kbd className="bg-app-fill text-app-micro rounded-app-xs px-1.5 py-0.5 font-mono font-medium">{children}</kbd>
    );
}

function StepButtons({ onStep }: { onStep: (by: 1 | -1) => void }) {
    const { detail } = useIntlayer("dashboard-transactions");
    return (
        <>
            <IconButton icon={ArrowUp01Icon} label={detail.previous.value} onClick={() => onStep(-1)} size="sm" />
            <IconButton icon={ArrowDown01Icon} label={detail.next.value} onClick={() => onStep(1)} size="sm" />
        </>
    );
}

/** The floating panel's bar: what is open, where it sits, and how to move or close it. */
function PanelBar({
    more,
    onClose,
    onStep,
    position,
    title,
}: {
    more: ReactNode;
    onClose: () => void;
    onStep: (by: 1 | -1) => void;
    position?: ReactNode;
    title: ReactNode;
}) {
    const { detail } = useIntlayer("dashboard-transactions");
    return (
        <div className="flex min-h-[62px] shrink-0 items-center gap-0 border-b px-2 sm:gap-2 sm:px-5">
            <Sheet.Title className="text-app-body max-sm:text-app-label min-w-0 flex-1 py-2 font-medium tracking-tight wrap-anywhere">
                {title}
            </Sheet.Title>
            {position ? (
                <span className="text-muted-foreground text-app-caption shrink-0 font-mono tabular-nums max-sm:sr-only">
                    {position}
                </span>
            ) : null}
            <StepButtons onStep={onStep} />
            {more}
            <IconButton
                className="ms-1"
                icon={Cancel01Icon}
                label={detail.hints.close.value}
                onClick={onClose}
                size="sm"
            />
        </div>
    );
}

function Chrome({
    body,
    categoryHint,
    foot,
    step,
}: {
    body: ReactNode;
    categoryHint: boolean;
    foot?: ReactNode;
    step?: "next" | "prev";
}) {
    const { detail } = useIntlayer("dashboard-transactions");
    const hints = (
        <>
            <span className="flex items-center gap-1">
                <Kbd>J</Kbd>
                <Kbd>K</Kbd>
                {detail.hints.move}
            </span>
            {categoryHint ? (
                <span className="flex items-center gap-1">
                    <Kbd>C</Kbd>
                    {detail.hints.category}
                </span>
            ) : null}
            <span className="flex items-center gap-1">
                <Kbd>⌫</Kbd>
                {detail.hints.delete}
            </span>
            <span className="flex items-center gap-1">
                <Kbd>Esc</Kbd>
                {detail.hints.close}
            </span>
        </>
    );
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div
                className={`min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto px-5 py-4 [&::-webkit-scrollbar]:hidden ${step ? "app-step-in" : ""}`}
                data-step={step}
            >
                {body}
            </div>
            <div
                className={`border-border flex shrink-0 flex-col gap-3 border-t px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] pointer-fine:pb-3 ${foot ? "" : "pointer-coarse:hidden"}`}
            >
                {foot}
                <div className="text-muted-foreground text-app-caption flex flex-wrap items-center gap-x-3 gap-y-1 pointer-coarse:hidden">
                    {hints}
                </div>
            </div>
        </div>
    );
}

/** The pinned pair: primary keeps its slot so Done hands keyboard focus back to Edit. */
function Actions({ primary, secondary }: { primary: ReactNode; secondary?: ReactNode }) {
    return (
        <div className="flex flex-wrap items-center gap-2.5">
            {secondary}
            {primary}
        </div>
    );
}

interface MoreMenuProps {
    row: FoldedRow;
    onClose: () => void;
    onDelete: () => void;
    onEditMerchant?: () => void;
    onLogAgain?: () => void;
}

function MoreMenu({ row, onClose, onDelete, onEditMerchant, onLogAgain }: MoreMenuProps) {
    const { id } = row;
    const { ledger } = useDashboard();
    const { review } = useIntlayer("dashboard-ledger");
    const { reviewed } = useRowWrites();
    const [ruling, setRuling] = useState(false);
    const needsReview =
        "income" in row && row.feeFor === null && row.at <= ledger.now && catalogOf(ledger).transaction(id)?.unreviewed;
    const { bulk, detail, form } = useIntlayer("dashboard-transactions");
    const merchant = useIntlayer("dashboard-merchant");
    const { toast } = useAccountFlows();
    const copyLink = async () => {
        await navigator.clipboard.writeText(`${window.location.origin}/transactions?entry=${id}`);
        toast({ text: detail.copied.value });
    };
    return (
        <>
            <Menu>
                <Menu.Trigger aria-label={detail.more.value} render={<Button size="icon-sm" variant="ghost" />}>
                    <HugeiconsIcon icon={MoreVerticalIcon} size={18} />
                </Menu.Trigger>
                <MenuContent sideOffset={6}>
                    {needsReview ? (
                        <Menu.Item onClick={() => reviewed([id])}>
                            <HugeiconsIcon icon={TickDouble02Icon} size={15} />
                            {review.mark}
                        </Menu.Item>
                    ) : null}
                    <Menu.Item onClick={copyLink}>
                        <HugeiconsIcon icon={Link01Icon} size={15} />
                        {detail.copyLink}
                    </Menu.Item>
                    {onLogAgain ? (
                        <Menu.Item onClick={onLogAgain}>
                            <HugeiconsIcon icon={Copy01Icon} size={15} />
                            {form.logAgain}
                        </Menu.Item>
                    ) : null}
                    {onLogAgain ? (
                        <Menu.Item onClick={() => setRuling(true)}>
                            <HugeiconsIcon icon={MagicWand01Icon} size={15} />
                            {bulk.createRule}
                        </Menu.Item>
                    ) : null}
                    {onEditMerchant ? (
                        <Menu.Item onClick={onEditMerchant}>
                            <HugeiconsIcon icon={Store01Icon} size={15} />
                            {merchant.edit}
                        </Menu.Item>
                    ) : null}
                    <Menu.Separator />
                    <Menu.Item onClick={onDelete} variant="destructive">
                        <HugeiconsIcon icon={Delete02Icon} size={15} />
                        {bulk.delete}
                    </Menu.Item>
                </MenuContent>
            </Menu>
            {ruling ? <RuleDialog onCreated={onClose} onOpenChange={setRuling} open picked={[row]} /> : null}
        </>
    );
}

export type EntryStart = "account" | "category" | "edit";

interface EntrySheetProps {
    author?: string | null;
    onClose: () => void;
    onDelete: (row: FoldedRow) => void;
    onEditMerchant?: (id: string) => void;
    position?: ReactNode;
    /** Bumped when something outside the editor rewrote the entry, so the editor drops what it read before. */
    revision?: number;
    onStep: (by: 1 | -1) => void;
    row: FoldedRow | null;
    start?: EntryStart;
    step?: "next" | "prev";
}

/** One entry or transfer, floating over the list: read first, then edit in place. */
export function EntrySheet({
    author,
    onClose,
    onDelete,
    onEditMerchant,
    onStep,
    position,
    revision,
    row,
    start,
    step,
}: EntrySheetProps) {
    const wide = useWide();
    const { detail } = useIntlayer("dashboard-transactions");
    const { ledger } = useDashboard();
    const { open } = useAccountFlows();
    const surface = useRef<HTMLDivElement | null>(null);
    // The sheet slides out after row clears, and it should carry the entry with it.
    const [shown, setShown] = useState(row);
    const [doomed, setDoomed] = useState<FoldedRow | null>(null);
    if (row && row !== shown) {
        setShown(row);
    }
    const closeToOpener = () => {
        const id = row?.id ?? shown?.id;
        onClose();
        const opener =
            id === undefined
                ? undefined
                : [...document.querySelectorAll<HTMLElement>("[data-entry-opener]")].find(
                      (each) => each.dataset.entryOpener === id
                  );
        opener?.focus();
    };
    const more = (() => {
        if (!row) {
            return null;
        }
        const remove = () => setDoomed(row);
        if ("fromId" in row) {
            return <MoreMenu row={row} onClose={onClose} onDelete={remove} />;
        }
        const doc = editableDoc(ledger.books, row.id);
        const logAgain = doc
            ? () => {
                  onClose();
                  open({ from: row.id, kind: "entry" });
              }
            : undefined;
        const editMerchant = row.feeFor === null && onEditMerchant ? () => onEditMerchant(row.id) : undefined;
        return (
            <MoreMenu
                row={row}
                onClose={onClose}
                onDelete={remove}
                onEditMerchant={editMerchant}
                onLogAgain={logAgain}
            />
        );
    })();
    const body = shown ? (
        <EntryBody
            active={row !== null}
            confirming={doomed !== null}
            key={shown.id}
            onClose={closeToOpener}
            author={author}
            onDelete={setDoomed}
            onEditMerchant={onEditMerchant}
            onStep={onStep}
            revision={revision}
            row={shown}
            start={start}
            step={step}
            surface={surface}
        />
    ) : null;
    const panel = (
        <Sheet
            onOpenChange={(isOpen) => (isOpen ? undefined : onClose())}
            open={row !== null}
            side={wide ? "right" : "bottom"}
        >
            <SheetContent
                ref={surface}
                className="flex min-h-0 flex-col"
                showClose={false}
                size={wide ? "auto" : "full"}
            >
                <PanelBar
                    more={more}
                    onClose={closeToOpener}
                    onStep={onStep}
                    position={position}
                    title={shown && "fromId" in shown ? detail.transferDetails : detail.entryDetails}
                />
                {body}
            </SheetContent>
        </Sheet>
    );
    return (
        <>
            <DeleteDialog
                onClose={() => setDoomed(null)}
                onDelete={() => {
                    if (doomed) {
                        onDelete(doomed);
                    }
                }}
                row={doomed}
            />
            {panel}
        </>
    );
}

function DeleteDialog({
    onClose,
    onDelete,
    row,
}: {
    onClose: () => void;
    onDelete: () => void;
    row: FoldedRow | null;
}) {
    const { ledger } = useDashboard();
    const { confirm: copy } = useIntlayer("dashboard-shell");
    const categoryName = useCategoryName();
    const date = useDateFormat();
    const { money } = useDisplayFormat();
    const [shown, setShown] = useState(row);
    if (row && row !== shown) {
        setShown(row);
    }
    const body = () => {
        if (!shown) {
            return null;
        }
        const { amount } = figureOf(ledger, shown);
        if ("fromId" in shown) {
            const name = `${ledger.accounts.get(shown.fromId)?.name ?? ""} → ${ledger.accounts.get(shown.toId)?.name ?? ""}`;
            return `${copy.summary({ amount: money(amount, ledger.currency), date: date.day(shown.day), name }).value} ${copy.transfer.value}`;
        }
        const category = ledger.categories.get(shown.topId);
        const name = shown.note.trim() || (category ? categoryName(category) : "");
        const summary = copy.summary({
            amount: money(shown.income ? amount : -amount, ledger.currency, "always"),
            date: date.day(shown.day),
            name,
        }).value;
        const account = shown.accountId === null ? undefined : ledger.accounts.get(shown.accountId)?.name;
        if (account === undefined || shown.at > ledger.now) {
            return summary;
        }
        const balance = shown.income ? copy.balanceDown({ account }) : copy.balanceUp({ account });
        return `${summary} ${balance.value}`;
    };
    return (
        <ConfirmDialog
            action={copy.delete}
            body={body()}
            cancel={copy.cancel}
            onAction={onDelete}
            onOpenChange={(open) => (open ? undefined : onClose())}
            open={row !== null}
            title={copy.title}
            tone="destructive"
        />
    );
}

/** The live plan an entry belongs to, as one of its charges or as the purchase it pays off. */
function planOf(ledger: Ledger, rowId: string, installmentId: string | null | undefined) {
    const charged = installmentId
        ? ledger.books.installments.find((row) => row.localId === installmentId)?.planId
        : undefined;
    const live = (id: string | undefined) =>
        ledger.books.installmentPlans.find((plan) => plan.deletedAt === null && plan.localId === id)?.localId;
    return (
        live(charged) ??
        ledger.books.installmentPlans.find((plan) => plan.deletedAt === null && plan.transactionId === rowId)?.localId
    );
}

function ReadTop({
    imageUrl,
    merchant,
    row,
    total,
    when,
}: {
    imageUrl: string | undefined;
    merchant: string;
    row: Exclude<FoldedRow, { fromId: string }>;
    total: string;
    when: string;
}) {
    const { ledger } = useDashboard();
    const { detail } = useIntlayer("dashboard-transactions");
    const { money } = useDisplayFormat();
    const standsAlone = row.feeFor !== null;
    const feeTotal = row.fees.reduce((sum, fee) => sum + fee.amount, 0);
    return (
        <>
            <div className="flex items-center gap-4">
                {standsAlone ? <FeeTile /> : <MerchantTile imageUrl={imageUrl} name={merchant} size="2xl" />}
                <span className="min-w-0">
                    <span className="text-app-compact block font-semibold wrap-anywhere">{merchant}</span>
                    <span className="text-muted-foreground text-app-label block font-mono tabular-nums">{when}</span>
                </span>
            </div>
            <div
                className={`text-app-display max-sm:text-app-compact mt-3 overflow-x-auto font-mono font-semibold tracking-tight whitespace-nowrap tabular-nums ${row.income ? "text-app-income" : "text-app-spend"}`}
            >
                {total}
            </div>
            {feeTotal > 0 ? (
                <div className="text-muted-foreground text-app-caption mt-1 font-mono tabular-nums">
                    {detail.feeOf({
                        amount: money(figureOf(ledger, row).amount - feeTotal, ledger.currency),
                        fee: money(feeTotal, ledger.currency),
                    })}
                </div>
            ) : null}
        </>
    );
}

function RecurringLink({ id }: { id: string }) {
    const { drawer } = useIntlayer("dashboard-ledger");
    return (
        <Link
            className="border-border text-app-body text-app-tint flex min-h-11 items-center justify-end border-b py-2 font-medium"
            search={{ item: id, tab: "all" }}
            to="/recurring"
        >
            {drawer.openRecurring}
        </Link>
    );
}

/** `plannedOnly` leaves out an entry outside any plan, where the read view says it has none. */
function InstallmentLine({
    installmentId,
    plannedOnly = false,
    rowId,
}: {
    installmentId: string | null | undefined;
    plannedOnly?: boolean;
    rowId: string;
}) {
    const { ledger } = useDashboard();
    const { detail, installmentOf } = useIntlayer("dashboard-transactions");
    const { drawer } = useIntlayer("dashboard-ledger");
    const planId = planOf(ledger, rowId, installmentId);
    if (plannedOnly && !planId) {
        return null;
    }
    const tag = installmentId ? installmentTags(ledger.books).get(installmentId) : undefined;
    return (
        <Line label={detail.installments}>
            <span className="text-muted-foreground">
                {tag ? installmentOf({ at: String(tag.at), of: String(tag.of) }) : null}
                {!tag && !planId ? detail.off : null}
            </span>
            {planId ? (
                <Link className="text-app-tint font-medium" params={{ planId }} to="/installments/$planId">
                    {drawer.openPlan}
                </Link>
            ) : null}
        </Line>
    );
}

function ReadEntry({
    author,
    imageUrl,
    merchant,
    onEdit,
    raw,
    row,
    total,
    when,
}: {
    author?: string | null;
    imageUrl: string | undefined;
    merchant: string;
    onEdit?: () => void;
    raw: ReturnType<ReturnType<typeof catalogOf>["transaction"]>;
    row: Exclude<FoldedRow, { fromId: string }>;
    total: string;
    when: string;
}) {
    const { ledger } = useDashboard();
    const { transactions: copy } = useIntlayer("dashboard-home");
    const { detail, form } = useIntlayer("dashboard-transactions");
    const { columns } = useIntlayer("dashboard-ledger");
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const repeatNames = useRepeatNames();
    const top = ledger.categories.get(row.topId);
    const category = row.categoryId
        ? ledger.books.categories.find((each) => each.localId === row.categoryId)
        : undefined;
    const name = top ? categoryName(top) : "";
    const standsAlone = row.feeFor !== null;
    const account = ledger.books.accounts.find((each) => each.localId === row.accountId);
    const foreign =
        raw?.currency && raw.currency !== ledger.currency && ISO_CURRENCY.test(raw.currency) ? raw.currency : null;
    const repeat = raw?.recurringType ?? 0;
    return (
        <>
            <ReadTop imageUrl={imageUrl} merchant={merchant} row={row} total={total} when={when} />
            <div className="mt-4 border-t pt-1">
                <Line label={copy.columns.category} onPress={onEdit}>
                    {standsAlone ? (
                        <span className="text-muted-foreground">{raw?.feeForId ? copy.cardFee : copy.transferFee}</span>
                    ) : (
                        <>
                            <span
                                aria-hidden
                                className="size-2 shrink-0 rounded-full"
                                style={{ backgroundColor: top?.color }}
                            />
                            <span className="min-w-0 font-medium wrap-anywhere">
                                {name}
                                {category?.name && category.localId !== top?.id
                                    ? ` · ${categoryName({ id: category.localId, name: category.name })}`
                                    : ""}
                            </span>
                        </>
                    )}
                </Line>
                <Line label={copy.columns.account} onPress={onEdit}>
                    {account ? <AccountTile account={accountLook(account)} size="sm" /> : null}
                    <span className="truncate font-medium">{account?.name ?? copy.noAccount}</span>
                </Line>
                <Line label={form.currency} onPress={onEdit}>
                    <span className="font-medium">{raw?.currency ?? ledger.currency}</span>
                </Line>
                {foreign && raw ? (
                    <Line label={detail.charged}>
                        <span className="font-mono tabular-nums">{money(raw.amount, foreign)}</span>
                    </Line>
                ) : null}
                <Line label={form.repeat} onPress={onEdit}>
                    <span className="text-muted-foreground">
                        {Object.entries(repeatNames).find(([type]) => Number(type) === repeat)?.[1] ?? repeatNames[0]}
                    </span>
                </Line>
                {repeat > 0 ? <RecurringLink id={row.id} /> : null}
                <InstallmentLine installmentId={raw?.installmentId} rowId={row.id} />
                {author ? <Line label={columns.loggedBy}>{author}</Line> : null}
                {raw?.details?.trim() ? (
                    <Line label={detail.note}>
                        <span className="text-muted-foreground">{raw.details}</span>
                    </Line>
                ) : null}
            </div>
            {raw ? <EntryRecord editable={onEdit !== undefined} entry={raw} merchant={merchant} /> : null}
        </>
    );
}

function useSheetKeys(
    onClose: () => void,
    onDelete: () => void,
    onStep: (by: 1 | -1) => void,
    onCategory: (() => void) | undefined,
    surface: RefObject<HTMLElement | null>,
    active: boolean,
    confirming: boolean
) {
    useEventListener(
        (listener) => {
            document.addEventListener("keydown", listener);
            return () => document.removeEventListener("keydown", listener);
        },
        (event: KeyboardEvent) => {
            const fieldEscape =
                event.key === "Escape" &&
                event.target instanceof Element &&
                event.target.matches("input, textarea, select") &&
                surface.current?.contains(event.target) === true;
            if (
                !active ||
                confirming ||
                event.defaultPrevented ||
                event.isComposing ||
                event.keyCode === IME_KEY_CODE ||
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                (!fieldEscape && event.target instanceof Element && event.target.closest(HUSHED_TARGETS))
            ) {
                return;
            }
            if (event.target instanceof Element) {
                // A confirm or picker on top owns the keys; the sheet's own dialog also holds this panel.
                const dialog = event.target.closest("[role=dialog], [role=alertdialog]");
                if (dialog !== null && !(surface.current !== null && dialog.contains(surface.current))) {
                    return;
                }
            }
            if (event.key === "Escape") {
                event.preventDefault();
                onClose();
            } else if (event.key === "Delete" || event.key === "Backspace") {
                onDelete();
            } else if (event.key === "c" && onCategory) {
                event.preventDefault();
                onCategory();
            } else if (event.key === "j" || event.key === "k") {
                onStep(event.key === "j" ? 1 : -1);
            }
        }
    );
}

function OpenPicker({ trigger }: { trigger: RefObject<HTMLButtonElement | null> }) {
    const timers = useTimers();
    // A picker measured mid-slide lands off its trigger.
    useOnMount(() => {
        let live = true;
        const open = async () => {
            const animations = trigger.current?.closest("[role=dialog]")?.getAnimations() ?? [];
            await Promise.allSettled(animations.map((animation) => animation.finished));
            if (live) {
                trigger.current?.click();
            }
        };
        timers.frame(() => {
            timers.frame(() => {
                void open();
            });
        });
        return () => {
            live = false;
        };
    });
    return null;
}

function EntryBody({
    active,
    confirming,
    onClose,
    author,
    onDelete,
    onEditMerchant,
    onStep,
    revision = 0,
    row,
    start,
    step,
    surface,
}: Omit<EntrySheetProps, "position" | "row"> & {
    active: boolean;
    confirming: boolean;
    row: FoldedRow;
    surface: RefObject<HTMLElement | null>;
}) {
    const { ledger } = useDashboard();
    const { open } = useAccountFlows();
    const { detail, form } = useIntlayer("dashboard-transactions");
    const weekday = useWeekday();
    const { clockTime, money } = useDisplayFormat();
    const categoryName = useCategoryName();
    const accountTrigger = useRef<HTMLButtonElement>(null);
    const categoryTrigger = useRef<HTMLButtonElement>(null);
    const [editing, setEditing] = useState(start);
    const remove = () => onDelete(row);
    const doc = "fromId" in row ? undefined : editableDoc(ledger.books, row.id);
    const openCategory = () => {
        if (categoryTrigger.current) {
            categoryTrigger.current.click();
        } else {
            setEditing("category");
        }
    };
    useSheetKeys(onClose, remove, onStep, doc ? openCategory : undefined, surface, active, confirming);
    const done = (
        <Actions
            primary={
                <Button className="min-w-32 flex-1" onClick={() => setEditing(undefined)} size="lg">
                    {detail.done}
                </Button>
            }
        />
    );
    const edit = (
        <Button className="min-w-32 flex-1" onClick={() => setEditing("edit")} size="lg">
            <HugeiconsIcon icon={PencilEdit02Icon} size={15} />
            {detail.edit}
        </Button>
    );
    const catalog = catalogOf(ledger);
    const raw = "fromId" in row ? undefined : catalog.transaction(row.id);
    const figure = figureOf(ledger, row);
    const time = clockTime(timeOfDay(row.at, ledger.offsetAt(row.at)));
    const when = `${weekday(row.day)}, ${time}`;
    if ("fromId" in row) {
        const stored = ledger.books.transfers.some((each) => each.localId === row.id);
        return (
            <Chrome
                body={<TransferBody editing={editing !== undefined} onDelete={remove} row={row} when={when} />}
                foot={stored && (editing ? done : <Actions primary={edit} />)}
                categoryHint={false}
                step={step}
            />
        );
    }
    const imageUrl = photoSrc(raw?.imageKey);
    const top = ledger.categories.get(row.topId);
    const merchantName = row.note.trim() || (top ? categoryName(top) : "");
    const total = money(row.income ? figure.amount : -figure.amount, ledger.currency, "always");
    const logAgain = doc
        ? () => {
              onClose();
              open({ from: row.id, kind: "entry" });
          }
        : undefined;
    const editMerchant = row.feeFor === null && onEditMerchant ? () => onEditMerchant(row.id) : undefined;
    if (doc && editing) {
        return (
            <Chrome
                body={
                    <>
                        {editing === "edit" ? null : (
                            <OpenPicker trigger={editing === "account" ? accountTrigger : categoryTrigger} />
                        )}
                        <EntryEditor
                            accountTrigger={accountTrigger}
                            autoAmountFocus={editing === "edit"}
                            categoryTrigger={categoryTrigger}
                            doc={doc}
                            imageUrl={imageUrl}
                            key={`${doc.localId}:${revision}`}
                            onDelete={remove}
                            onEditMerchant={editMerchant}
                            onLogAgain={() => logAgain?.()}
                            total={total}
                        >
                            <EntryRecord editable entry={doc} merchant={merchantName} />
                        </EntryEditor>
                        {(raw?.recurringType ?? 0) > 0 ? <RecurringLink id={row.id} /> : null}
                        <InstallmentLine installmentId={raw?.installmentId} plannedOnly rowId={row.id} />
                    </>
                }
                categoryHint
                foot={done}
                step={step}
            />
        );
    }
    return (
        <Chrome
            body={
                <ReadEntry
                    author={author}
                    imageUrl={imageUrl}
                    merchant={merchantName}
                    onEdit={doc ? () => setEditing("edit") : undefined}
                    raw={raw}
                    row={row}
                    total={total}
                    when={when}
                />
            }
            categoryHint={!!doc}
            foot={
                doc ? (
                    <Actions
                        primary={edit}
                        secondary={
                            logAgain ? (
                                <Button onClick={logAgain} size="lg" variant="outline">
                                    <HugeiconsIcon icon={Copy01Icon} size={15} />
                                    {form.logAgain}
                                </Button>
                            ) : null
                        }
                    />
                ) : (
                    <p className="text-muted-foreground text-app-label">{detail.editOnPhone}</p>
                )
            }
            step={step}
        />
    );
}

function TransferBody({
    editing,
    onDelete,
    row,
    when,
}: {
    editing: boolean;
    onDelete: () => void;
    row: Extract<FoldedRow, { fromId: string }>;
    when: string;
}) {
    const { ledger } = useDashboard();
    const { detail } = useIntlayer("dashboard-transactions");
    const { money } = useDisplayFormat();
    const catalog = catalogOf(ledger);
    const doc = ledger.books.transfers.find((each) => each.localId === row.id);
    if (!doc) {
        return null;
    }
    const moves = transferMoves(row, ledger.currency);
    const side = (id: string | null) => {
        const look = id === null ? null : catalog.account(id);
        return (
            <span className="text-foreground flex items-center gap-2 font-medium wrap-anywhere">
                {look ? <AccountTile account={look} size="md" /> : null}
                {id === null ? "" : ledger.accounts.get(id)?.name}
            </span>
        );
    };
    const impact = (
        <>
            <div className="text-muted-foreground text-app-caption mt-6 mb-1 font-medium">{detail.moves}</div>
            <div className="border-border border-t">
                <Line label={side(row.fromId)}>
                    <span className="text-app-spend font-mono tabular-nums">
                        {money(-moves.sent, row.sentCurrency, "always")}
                    </span>
                </Line>
                <Line label={side(row.toId)}>
                    <span className="text-app-income font-mono tabular-nums">
                        {money(row.arrived, row.arrivedCurrency, "always")}
                    </span>
                </Line>
                {moves.apart.map((fee) => (
                    <Line key={fee.id} label={detail.fee}>
                        <span className="text-app-spend font-mono tabular-nums">
                            {money(-fee.amount, ledger.currency, "always")}
                        </span>
                    </Line>
                ))}
                <TransferImpact currency={ledger.currency} fee={tally(ledger, [row]).out} />
            </div>
        </>
    );
    if (editing) {
        return (
            <TransferEditor doc={doc} onDelete={onDelete}>
                {impact}
            </TransferEditor>
        );
    }
    return (
        <>
            <div className="text-app-title flex flex-wrap items-center gap-3">
                {side(row.fromId)} <span aria-hidden>→</span> {side(row.toId)}
            </div>
            <p className="text-app-display max-sm:text-app-compact mt-3 overflow-x-auto font-mono font-semibold tracking-tight whitespace-nowrap tabular-nums">
                {money(row.sent, row.sentCurrency)}
            </p>
            <div className="mt-4 border-t">
                <Line label={detail.received}>
                    <span className="font-mono tabular-nums">{money(row.arrived, row.arrivedCurrency)}</span>
                </Line>
                <Line label={detail.date}>
                    <span className="font-mono tabular-nums">{when}</span>
                </Line>
                {doc.note?.trim() ? <Line label={detail.note}>{doc.note}</Line> : null}
            </div>
            {impact}
        </>
    );
}
