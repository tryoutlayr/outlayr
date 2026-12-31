import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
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
import { useOnChange, useOnMount, useTimers } from "@outlayr/shared/lifecycle";
import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AccountTile, FeeTile, MerchantTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { flowMotionFrom } from "@/components/ui/flow-motion";
import { IconButton } from "@/components/ui/icon-button";
import { Kbd as KeyCap } from "@/components/ui/kbd";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu-content";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SheetRow } from "@/components/ui/sheet-row";
import { editableDoc } from "@/lib/bulk-writes";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { useEntryOwnership } from "@/lib/entry-ownership";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";

import { catalogOf } from "../home/catalog";
import { timeOfDay, unbroken, useCategoryName } from "../home/format";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import { useWide } from "../insights/use-wide";
import { QuestionPane } from "./email-parts";
import { EntryEditor } from "./entry-editor-lazy";
import { useRepeatNames } from "./entry-form-parts";
import { planOf } from "./entry-links";
import { EntryPane } from "./entry-pane";
import { usePaneKeys } from "./entry-pane-shell";
import { EntryRecord } from "./entry-record";
import { installmentTags, tally, transferMoves } from "./model";
import { QueueBarTitle, QueueDone } from "./review-queue";
import type { QueueChromeProps } from "./review-queue";
import { useRowWrites } from "./row-actions";
import { RuleDialog } from "./rule-dialog-lazy";
import { TransferEditor } from "./transfer-editor-lazy";
import { TransferImpact } from "./transfer-impact";
import { TxEmpty } from "./tx-empty";
import { useWeekday } from "./use-day-title";
import { useDeleteRefusal } from "./use-delete";

const ISO_CURRENCY = /^[A-Z]{3,4}$/u;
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
    queue,
    title,
}: {
    more: ReactNode;
    onClose: () => void;
    onStep: (by: 1 | -1) => void;
    position?: ReactNode;
    queue?: QueueChromeProps;
    title: ReactNode;
}) {
    const { detail } = useIntlayer("dashboard-transactions");
    if (queue) {
        return (
            <div className="flex min-h-[54px] shrink-0 items-center gap-1.5 border-b px-2 sm:gap-2 sm:px-4">
                <IconButton
                    className="max-sm:-ms-1"
                    icon={ArrowLeft01Icon}
                    label={detail.hints.close.value}
                    onClick={onClose}
                    size="sm"
                />
                <SheetTitle className="text-app-label flex min-w-0 flex-1 items-center font-normal">
                    <QueueBarTitle label={queue.label} position={queue.position} total={queue.total} />
                </SheetTitle>
                {more}
                <IconButton
                    className="ms-1 max-sm:hidden"
                    icon={Cancel01Icon}
                    label={detail.hints.close.value}
                    onClick={onClose}
                    size="sm"
                />
            </div>
        );
    }
    return (
        <div className="flex min-h-[62px] shrink-0 items-center gap-0 border-b px-2 sm:gap-2 sm:px-5">
            <SheetTitle className="text-app-body max-sm:text-app-label min-w-0 flex-1 py-2 font-medium tracking-tight wrap-anywhere">
                {title}
            </SheetTitle>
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

const sheetMotion = flowMotionFrom("entry-sheet");

function Chrome({ body, categoryHint, foot }: { body: ReactNode; categoryHint: boolean; foot?: ReactNode }) {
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
            <div className="relative min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto px-5 py-4 [&::-webkit-scrollbar]:hidden">
                <div ref={sheetMotion}>{body}</div>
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
    onEditAllFields?: () => void;
    onEditMerchant?: () => void;
    onLogAgain?: () => void;
}

function MoreMenu({ row, onClose, onDelete, onEditAllFields, onEditMerchant, onLogAgain }: MoreMenuProps) {
    const { id } = row;
    const { ledger } = useDashboard();
    const { review } = useIntlayer("dashboard-ledger");
    const { reviewed } = useRowWrites();
    const { deletesOthers } = useEntryOwnership();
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
                <MenuTrigger
                    aria-label={detail.more.value}
                    // The pane ends where it does, and would cut a ring outside it.
                    render={
                        <Button
                            className="focus-visible:-outline-offset-2"
                            look="panel"
                            size="icon-sm"
                            variant="ghost"
                        />
                    }
                >
                    <HugeiconsIcon icon={MoreVerticalIcon} size={18} />
                </MenuTrigger>
                <MenuContent align="end" sideOffset={6}>
                    {needsReview ? (
                        <MenuItem onClick={() => reviewed([id])}>
                            <HugeiconsIcon icon={TickDouble02Icon} size={15} />
                            {review.mark}
                        </MenuItem>
                    ) : null}
                    <MenuItem onClick={copyLink}>
                        <HugeiconsIcon icon={Link01Icon} size={15} />
                        {detail.copyLink}
                    </MenuItem>
                    {onLogAgain ? (
                        <MenuItem onClick={onLogAgain}>
                            <HugeiconsIcon icon={Copy01Icon} size={15} />
                            {form.logAgain}
                        </MenuItem>
                    ) : null}
                    {onLogAgain ? (
                        <MenuItem onClick={() => setRuling(true)}>
                            <HugeiconsIcon icon={MagicWand01Icon} size={15} />
                            {bulk.createRule}
                        </MenuItem>
                    ) : null}
                    {onEditMerchant ? (
                        <MenuItem onClick={onEditMerchant}>
                            <HugeiconsIcon icon={Store01Icon} size={15} />
                            {merchant.edit}
                        </MenuItem>
                    ) : null}
                    {onEditAllFields ? (
                        <MenuItem onClick={onEditAllFields}>
                            <HugeiconsIcon icon={PencilEdit02Icon} size={15} />
                            {detail.allFields}
                        </MenuItem>
                    ) : null}
                    {deletesOthers(id) ? null : (
                        <>
                            <MenuSeparator />
                            <MenuItem onClick={onDelete} variant="destructive">
                                <HugeiconsIcon icon={Delete02Icon} size={15} />
                                {bulk.delete}
                            </MenuItem>
                        </>
                    )}
                </MenuContent>
            </Menu>
            {ruling ? <RuleDialog onCreated={onClose} onOpenChange={setRuling} open picked={[row]} /> : null}
        </>
    );
}

function EntryMore({
    row,
    onClose,
    onDelete,
    onEditAllFields,
    onEditMerchant,
}: {
    row: FoldedRow;
    onClose: () => void;
    onDelete: () => void;
    onEditAllFields?: () => void;
    onEditMerchant?: (id: string) => void;
}) {
    const { ledger } = useDashboard();
    const { open } = useAccountFlows();
    if ("fromId" in row) {
        return <MoreMenu row={row} onClose={onClose} onDelete={onDelete} onEditAllFields={onEditAllFields} />;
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
            onDelete={onDelete}
            onEditAllFields={onEditAllFields}
            onEditMerchant={editMerchant}
            onLogAgain={logAgain}
        />
    );
}

function DetailBar({
    more,
    onActions,
    onStep,
    position,
    queue,
}: {
    more: ReactNode;
    onActions?: () => void;
    onStep: (by: 1 | -1) => void;
    position?: ReactNode;
    queue?: QueueChromeProps;
}) {
    const { detail } = useIntlayer("dashboard-transactions");
    const { selection } = useIntlayer("dashboard-ledger");
    return (
        <div className="flex min-h-[54px] shrink-0 items-center gap-2 border-b">
            <span className="text-muted-foreground text-app-caption min-w-0 flex-1 truncate font-mono tabular-nums">
                {queue ? (
                    <QueueBarTitle label={queue.label} position={queue.position} total={queue.total} />
                ) : (
                    (position ?? detail.entryDetails)
                )}
            </span>
            <div className="flex shrink-0 items-center gap-0.5">
                {onActions ? (
                    <Button
                        className="text-app-label h-8 gap-1.5 px-2 font-normal"
                        onClick={onActions}
                        type="button"
                        variant="ghost"
                    >
                        <span>{selection.actions}</span>
                        <KeyCap>⌘K</KeyCap>
                    </Button>
                ) : null}
                <Button
                    aria-label={detail.previous.value}
                    className="text-app-label h-8 gap-1.5 px-2 font-normal"
                    onClick={() => onStep(-1)}
                    type="button"
                    variant="ghost"
                >
                    <KeyCap>K</KeyCap>
                    <span>{detail.previousShort}</span>
                </Button>
                <Button
                    aria-label={detail.next.value}
                    className="text-app-label h-8 gap-1.5 px-2 font-normal"
                    onClick={() => onStep(1)}
                    type="button"
                    variant="ghost"
                >
                    <KeyCap>J</KeyCap>
                    <span>{detail.nextShort}</span>
                </Button>
                {more}
            </div>
        </div>
    );
}

const canDeskPane = (ledger: Ledger, row: FoldedRow | null) =>
    row !== null &&
    ("fromId" in row
        ? ledger.books.transfers.some((each) => each.localId === row.id && each.deletedAt === null)
        : editableDoc(ledger.books, row.id) !== undefined);

interface EntryDetailProps {
    author?: string | null;
    categoryRequest?: number;
    editAllRequest?: number;
    onActions?: () => void;
    onClose: () => void;
    onDelete: (row: FoldedRow) => void;
    onEditMerchant?: (id: string) => void;
    onStep: (by: 1 | -1) => void;
    position?: ReactNode;
    queue?: QueueChromeProps;
    revision?: number;
    row: FoldedRow | null;
}

/** The entry beside the list on desktop: the same read view and editors, docked instead of in a sheet. */
export function EntryDetail({
    author,
    categoryRequest,
    editAllRequest,
    onActions,
    onClose,
    onDelete,
    onEditMerchant,
    onStep,
    position,
    queue,
    revision,
    row,
}: EntryDetailProps) {
    const { ledger } = useDashboard();
    const { detail } = useIntlayer("dashboard-transactions");
    const [doomed, setDoomed] = useState<FoldedRow | null>(null);
    const refusesDelete = useDeleteRefusal();
    const askDelete = (target: FoldedRow) => {
        if (!refusesDelete(target.id)) {
            setDoomed(target);
        }
    };
    const [allFieldsFor, setAllFieldsFor] = useState<string | null>(null);
    useOnChange([row?.id], () => {
        setAllFieldsFor(null);
        return undefined;
    });
    useOnChange([editAllRequest], () => {
        if (row && canDeskPane(ledger, row)) {
            setAllFieldsFor(row.id);
        }
        return undefined;
    });
    const canEditAll = canDeskPane(ledger, row);
    let content: ReactNode;
    if (row && "income" in row && queue?.question) {
        content = (
            <QuestionPane
                busy={queue.busy}
                key={row.id}
                keys="inline"
                {...queue.question}
                onClose={onClose}
                onSkip={queue.onSkip}
                onStep={onStep}
                row={row}
            />
        );
    } else if (row && canEditAll) {
        content = (
            <EntryPane
                active
                author={author}
                categoryRequest={categoryRequest}
                editingAll={allFieldsFor === row.id}
                key={row.id}
                keys="inline"
                onClose={onClose}
                onDelete={() => askDelete(row)}
                onEditAllDone={() => setAllFieldsFor(null)}
                onEditAllFields={() => setAllFieldsFor(row.id)}
                onEditMerchant={onEditMerchant}
                queue={queue}
                onStep={onStep}
                revision={revision}
                row={row}
            />
        );
    } else if (row) {
        content = (
            <EntryBody
                active
                author={author}
                key={row.id}
                keys="inline"
                onClose={onClose}
                onDelete={askDelete}
                onEditMerchant={onEditMerchant}
                onStep={onStep}
                revision={revision}
                row={row}
            />
        );
    } else {
        content = (
            <div className="grid min-h-0 flex-1 place-items-center">
                <TxEmpty body={detail.noSelection.line} title={detail.noSelection.title} />
            </div>
        );
    }
    return (
        <div className="app-tx-detail flex min-h-0 flex-1 flex-col">
            <DetailBar
                more={
                    row && (canEditAll || !queue?.question) ? (
                        <EntryMore
                            onClose={onClose}
                            onDelete={() => askDelete(row)}
                            onEditAllFields={canEditAll ? () => setAllFieldsFor(row.id) : undefined}
                            onEditMerchant={onEditMerchant}
                            row={row}
                        />
                    ) : null
                }
                onStep={onStep}
                onActions={onActions}
                position={position}
                queue={queue}
            />
            {content}
            <DeleteDialog
                onClose={() => setDoomed(null)}
                onDelete={() => {
                    const target = doomed;
                    setDoomed(null);
                    if (target) {
                        onDelete(target);
                    }
                }}
                row={doomed}
            />
        </div>
    );
}

export type EntryStart = "account" | "category" | "edit";

interface EntrySheetProps {
    author?: string | null;
    body?: "desk";
    onClose: () => void;
    onDelete: (row: FoldedRow) => void;
    onEditMerchant?: (id: string) => void;
    open?: boolean;
    position?: ReactNode;
    queue?: QueueChromeProps;
    /** Bumped when something outside the editor rewrote the entry, so the editor drops what it read before. */
    revision?: number;
    onStep: (by: 1 | -1) => void;
    row: FoldedRow | null;
    start?: EntryStart;
}

/** One entry or transfer, floating over the list: read first, then edit in place. */
export function EntrySheet({
    author,
    body: bodyMode,
    onClose,
    onDelete,
    onEditMerchant,
    open: openProp,
    onStep,
    position,
    queue,
    revision,
    row,
    start,
}: EntrySheetProps) {
    const wide = useWide();
    const { ledger } = useDashboard();
    const { detail } = useIntlayer("dashboard-transactions");
    const [allFieldsFor, setAllFieldsFor] = useState<string | null>(null);
    useOnChange([row?.id], () => {
        setAllFieldsFor(null);
        return undefined;
    });
    const deskBody = bodyMode === "desk";
    // The sheet slides out after row clears, and it should carry the entry with it.
    const [shown, setShown] = useState(row);
    const [doomed, setDoomed] = useState<FoldedRow | null>(null);
    const refusesDelete = useDeleteRefusal();
    const askDelete = (target: FoldedRow) => {
        if (!refusesDelete(target.id)) {
            setDoomed(target);
        }
    };
    if (row && row !== shown) {
        setShown(row);
    }
    // J and K can step past the row that opened the sheet, so closing focuses the row of the entry last shown.
    const openerFocus = () =>
        [...document.querySelectorAll<HTMLElement>("[data-entry-opener]:not([data-still] *)")].find(
            (each) => each.dataset.entryOpener === shown?.id
        ) ?? null;
    const open = openProp ?? row !== null;
    const deskPane = deskBody && canDeskPane(ledger, shown);
    const moreRow = queue?.question && !canDeskPane(ledger, row) ? null : row;
    const more = moreRow ? (
        <EntryMore
            onClose={onClose}
            onDelete={() => askDelete(moreRow)}
            onEditAllFields={deskPane ? () => setAllFieldsFor(moreRow.id) : undefined}
            onEditMerchant={onEditMerchant}
            row={moreRow}
        />
    ) : null;
    let body: ReactNode = null;
    if (queue) {
        if (queue.done) {
            body = (
                <div
                    className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto py-6"
                    data-motion="dissolve"
                >
                    <QueueDone
                        empty={queue.empty}
                        onExit={queue.onExit}
                        onReviewSkipped={queue.onReviewSkipped}
                        skipped={queue.skippedCount}
                    />
                </div>
            );
        } else if (row && "income" in row && queue.question) {
            body = (
                <QuestionPane
                    busy={queue.busy}
                    key={row.id}
                    keys="sheet"
                    {...queue.question}
                    onClose={onClose}
                    onSkip={queue.onSkip}
                    onStep={onStep}
                    row={row}
                />
            );
        } else if (row && canDeskPane(ledger, row)) {
            body = (
                <EntryPane
                    active
                    author={author}
                    editingAll={allFieldsFor === row.id}
                    key={row.id}
                    keys="sheet"
                    onClose={onClose}
                    onDelete={() => askDelete(row)}
                    onEditAllDone={() => setAllFieldsFor(null)}
                    onEditAllFields={() => setAllFieldsFor(row.id)}
                    onEditMerchant={onEditMerchant}
                    onStep={onStep}
                    queue={queue}
                    revision={revision}
                    row={row}
                />
            );
        } else if (row) {
            body = (
                <EntryBody
                    active
                    key={row.id}
                    onClose={onClose}
                    author={author}
                    onDelete={askDelete}
                    onEditMerchant={onEditMerchant}
                    onStep={onStep}
                    revision={revision}
                    row={row}
                    start={start}
                />
            );
        }
    } else if (shown && deskPane) {
        body = (
            <EntryPane
                active={row !== null}
                author={author}
                editingAll={allFieldsFor === shown.id}
                key={shown.id}
                keys="sheet"
                onClose={onClose}
                onDelete={() => askDelete(shown)}
                onEditAllDone={() => setAllFieldsFor(null)}
                onEditAllFields={() => setAllFieldsFor(shown.id)}
                onEditMerchant={onEditMerchant}
                onStep={onStep}
                revision={revision}
                row={shown}
            />
        );
    } else if (shown) {
        body = (
            <EntryBody
                active={row !== null}
                key={shown.id}
                onClose={onClose}
                author={author}
                onDelete={askDelete}
                onEditMerchant={onEditMerchant}
                onStep={onStep}
                revision={revision}
                row={shown}
                start={start}
            />
        );
    }
    const panel = (
        <Sheet onOpenChange={(isOpen) => (isOpen ? undefined : onClose())} open={open} side={wide ? "right" : "bottom"}>
            <SheetContent
                className="flex min-h-0 flex-col"
                data-entry-sheet
                finalFocus={openerFocus}
                showCloseButton={false}
                size={wide ? "auto" : "full"}
            >
                <PanelBar
                    more={more}
                    onClose={onClose}
                    onStep={onStep}
                    position={position}
                    queue={queue}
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
    const { bulk } = useIntlayer("dashboard-ledger");
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const [shown, setShown] = useState(row);
    if (row && row !== shown) {
        setShown(row);
    }
    const body = () => {
        if (!shown) {
            return null;
        }
        const { shown: printed } = figureOf(ledger, shown);
        if ("fromId" in shown) {
            const name = `${ledger.accounts.get(shown.fromId)?.name ?? ""} → ${ledger.accounts.get(shown.toId)?.name ?? ""}`;
            return `${name}, ${money(printed.amount, printed.currency)}. ${bulk.deleteBody.value}`;
        }
        const category = ledger.categories.get(shown.topId);
        const name = shown.note.trim() || (category ? categoryName(category) : "");
        return `${name}, ${money(printed.amount, printed.currency)}. ${bulk.deleteBody.value}`;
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
            {feeTotal > 0 && !row.unvalued ? (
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
                {foreign && raw && !row.unvalued ? (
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
    onClose,
    author,
    onDelete,
    onEditMerchant,
    onStep,
    revision = 0,
    row,
    start,
    keys = "sheet",
}: Omit<EntrySheetProps, "position" | "row"> & {
    active: boolean;
    keys?: "sheet" | "inline";
    row: FoldedRow;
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
    usePaneKeys({ active, mode: keys, onCategory: doc ? openCategory : undefined, onClose, onDelete: remove, onStep });
    const done = (
        <Actions
            primary={
                <Button className="min-w-32 flex-1" look="panel" onClick={() => setEditing(undefined)} size="lg">
                    {detail.done}
                </Button>
            }
        />
    );
    const edit = (
        <Button className="min-w-32 flex-1" look="panel" onClick={() => setEditing("edit")} size="lg">
            <HugeiconsIcon icon={PencilEdit02Icon} size={15} />
            {detail.edit}
        </Button>
    );
    const catalog = catalogOf(ledger);
    const raw = "fromId" in row ? undefined : catalog.transaction(row.id);
    const figure = figureOf(ledger, row);
    const time = unbroken(clockTime(timeOfDay(row.at, ledger.offsetAt(row.at))));
    const when = `${weekday(row.day)}, ${time}`;
    if ("fromId" in row) {
        const stored = ledger.books.transfers.some((each) => each.localId === row.id);
        return (
            <Chrome
                body={<TransferBody editing={editing !== undefined} onDelete={remove} row={row} when={when} />}
                foot={stored && (editing ? done : <Actions primary={edit} />)}
                categoryHint={false}
            />
        );
    }
    const imageUrl = photoSrc(raw?.imageKey);
    const top = ledger.categories.get(row.topId);
    const merchantName = row.note.trim() || (top ? categoryName(top) : "");
    const total = money(row.income ? figure.shown.amount : -figure.shown.amount, figure.shown.currency, "always");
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
                                <Button look="panel" onClick={logAgain} size="lg" variant="outline">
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
