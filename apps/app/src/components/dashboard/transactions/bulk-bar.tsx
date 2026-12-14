import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import HashtagIcon from "@hugeicons/core-free-icons/HashtagIcon";
import MagicWand01Icon from "@hugeicons/core-free-icons/MagicWand01Icon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import TickDouble02Icon from "@hugeicons/core-free-icons/TickDouble02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { accountLook } from "@outlayr/money/ledger-log";
import { Input } from "panelui-web/input";
import { Menu } from "panelui-web/menu";
import { Toolbar } from "panelui-web/toolbar";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { AccountTile } from "@/components/ledger/tiles";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { MenuContent } from "@/components/ui/menu-content";
import { bulkEdited, toAccount, toCategory } from "@/lib/bulk-writes";
import type { BulkChange } from "@/lib/bulk-writes";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { recordBooks, useTagBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { createdTag, findTag, linkRows, normalizeTagName, TAG_NAME_LIMIT } from "@/lib/rule-writes";

import type { FoldedRow } from "../home/rows";
import { merchantOf, SUB_OPTION, useCategoryOptions } from "./entry-form";
import { tally } from "./model";
import { RuleDialog } from "./rule-dialog";
import { entryNotices } from "./use-delete";
import type { LedgerList } from "./use-ledger-list";

const ACTION =
    "text-app-label text-foreground gap-1.5 px-2.5 h-7 rounded-app-sm border border-app-edge bg-app-bg font-medium whitespace-nowrap shadow-none hover:bg-app-fill";
const LIST = "max-h-80 overflow-y-auto";
// The column narrows beside the rail and the dock; icons alone keep the bar inside it, labels stay for screen readers.
const LABEL = "@max-5xl:sr-only";
const nowMs = () => Date.now();

function TagAction({ ids, list }: { ids: readonly string[]; list: LedgerList }) {
    const committer = useLedgerCommitter(entryNotices);
    const tagBooks = useTagBooks();
    const { bulk } = useIntlayer("dashboard-ledger");
    const { form } = useIntlayer("dashboard-transactions");
    const [needle, setNeedle] = useState("");
    const name = normalizeTagName(needle).slice(0, TAG_NAME_LIMIT);
    const shown = list.tags.filter((tag) => tag.name.toLocaleLowerCase().includes(name.toLocaleLowerCase()));
    const fresh = name !== "" && findTag(list.tags, name) === undefined;
    const tagWith = (tagId: string, tagName: string, created: boolean) => {
        const at = nowMs();
        const links = linkRows(
            tagBooks.links,
            ids.map((id) => ({ entry: { id }, tagIds: [tagId] })),
            at
        );
        void committer.commit([...(created ? [createdTag(tagId, tagName, at)] : []), ...links], {
            failed: form.saveFailed.value,
            saved: bulk.tagged({ count: String(ids.length), name: tagName }).value,
        });
        setNeedle("");
    };
    return (
        <Menu onOpenChange={(open) => (open ? null : setNeedle(""))}>
            <Menu.Trigger render={<Toolbar.Button className={ACTION} />}>
                <HugeiconsIcon icon={HashtagIcon} size={14} strokeWidth={2} />
                <span className={LABEL}>{bulk.addTag}</span>
            </Menu.Trigger>
            <MenuContent className="w-60" side="bottom" sideOffset={8}>
                <Input
                    aria-label={bulk.searchTags.value}
                    autoFocus
                    className="mb-1.5"
                    maxLength={TAG_NAME_LIMIT}
                    onChange={(event) => setNeedle(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" && fresh) {
                            tagWith(crypto.randomUUID(), name, true);
                        }
                        if (event.key !== "Escape" && event.key !== "ArrowDown" && event.key !== "ArrowUp") {
                            event.stopPropagation();
                        }
                    }}
                    placeholder={bulk.searchTags.value}
                    value={needle}
                />
                <div className={LIST}>
                    {shown.map((tag) => (
                        <Menu.Item key={tag.localId} onClick={() => tagWith(tag.localId, tag.name, false)}>
                            <span className="text-muted-foreground font-mono">#</span>
                            {tag.name}
                        </Menu.Item>
                    ))}
                    {fresh ? (
                        <Menu.Item onClick={() => tagWith(crypto.randomUUID(), name, true)}>
                            {bulk.createTag({ name })}
                        </Menu.Item>
                    ) : null}
                </div>
            </MenuContent>
        </Menu>
    );
}

interface BulkBarProps {
    children: ReactNode;
    list: LedgerList;
    onClear: () => void;
    onDelete: () => void;
    picked: readonly FoldedRow[];
}

export function BulkBar({ children, list, onClear, onDelete, picked }: BulkBarProps) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter(entryNotices);
    const words = useIntlayer("dashboard-ledger");
    const { bulk, form } = useIntlayer("dashboard-transactions");
    const { changePreview } = useIntlayer("dashboard-transaction-actions");
    const { money } = useDisplayFormat();
    const expense = useCategoryOptions(ledger, false);
    const income = useCategoryOptions(ledger, true);
    const [confirming, setConfirming] = useState(false);
    const [ruling, setRuling] = useState(false);
    const entries = picked.flatMap((row) => ("fromId" in row ? [] : [row]));
    const ids = entries.map((row) => row.id);
    const kinds = new Set(entries.map((row) => row.income));
    const totals = tally(ledger, picked);
    const count = String(picked.length);
    const [pending, setPending] = useState<{ change: BulkChange; label: ReactNode } | null>(null);
    const prepare = (change: BulkChange) => {
        const current = committer.current();
        const edited = bulkEdited(
            current,
            recordBooks(db),
            picked.map((row) => row.id),
            change,
            (values) => form.feeNote({ merchant: merchantOf(current, values) }).value
        );
        return { ...edited, counts: { count: String(edited.count), skipped: String(edited.skipped) } };
    };
    const preview = pending && prepare(pending.change);
    const apply = () => {
        if (!pending || !preview) {
            return;
        }
        const edit = prepare(pending.change);
        setPending(null);
        if (edit.count === 0 || edit.count !== preview.count) {
            committer.notify({ failed: true, text: form.saveFailed.value });
            return;
        }
        committer.commitWithUndo(edit.rows, {
            failed: form.saveFailed.value,
            text: edit.skipped === 0 ? bulk.updated(edit.counts).value : bulk.updatedSkipped(edit.counts).value,
        });
        onClear();
    };
    const categories = [
        ...(kinds.has(false) ? expense.map((option) => ({ ...option, income: false })) : []),
        ...(kinds.has(true) ? income.map((option) => ({ ...option, income: true })) : []),
    ];
    return (
        <div className="app-bulk-in bg-card text-app-label rounded-app-md sticky top-[calc(var(--spacing-app-header)+env(safe-area-inset-top))] z-10 flex flex-wrap items-center gap-x-3 gap-y-2 border px-3 py-2 lg:top-0">
            <HugeiconsIcon aria-hidden className="text-muted-foreground shrink-0" icon={TickDouble02Icon} size={15} />
            <output className="flex flex-wrap items-baseline gap-x-2 font-mono tabular-nums">
                <span className="font-medium">{bulk.selected({ count })}</span>
                <span className={totals.in < totals.out ? "text-app-spend" : "text-app-income"}>
                    {money(totals.in - totals.out, ledger.currency, "always")}
                </span>
            </output>
            {children}
            <Toolbar
                aria-label={bulk.selected({ count }).value}
                className="ms-auto max-w-full flex-wrap"
                variant="inline"
            >
                {ids.length > 0 ? (
                    <>
                        <Menu>
                            <Menu.Trigger render={<Toolbar.Button className={ACTION} />}>
                                <HugeiconsIcon icon={Tag01Icon} size={14} strokeWidth={2} />
                                <span className={LABEL}>{words.bulk.setCategory}</span>
                            </Menu.Trigger>
                            <MenuContent className={LIST} side="bottom" sideOffset={8}>
                                {categories.map((option) => (
                                    <Menu.Item
                                        className={option.parent ? SUB_OPTION : undefined}
                                        key={option.value}
                                        onClick={() =>
                                            setPending({
                                                change: toCategory(option.value, option.income),
                                                label: (
                                                    <>
                                                        {words.bulk.setCategory} · {option.label}
                                                    </>
                                                ),
                                            })
                                        }
                                    >
                                        {option.icon}
                                        <span className="min-w-0 wrap-anywhere whitespace-normal">{option.label}</span>
                                    </Menu.Item>
                                ))}
                            </MenuContent>
                        </Menu>
                        <Menu>
                            <Menu.Trigger render={<Toolbar.Button className={ACTION} />}>
                                <HugeiconsIcon icon={CreditCardIcon} size={14} strokeWidth={2} />
                                <span className={LABEL}>{words.bulk.setAccount}</span>
                            </Menu.Trigger>
                            <MenuContent className={LIST} side="bottom" sideOffset={8}>
                                {openAccounts(ledger.books).map((row) => (
                                    <Menu.Item
                                        key={row.localId}
                                        onClick={() =>
                                            setPending({
                                                change: toAccount(row.localId),
                                                label: (
                                                    <>
                                                        {words.bulk.setAccount} · {row.name}
                                                    </>
                                                ),
                                            })
                                        }
                                    >
                                        <AccountTile account={accountLook(row)} size="sm" />
                                        {row.name}
                                    </Menu.Item>
                                ))}
                            </MenuContent>
                        </Menu>
                        <TagAction ids={ids} list={list} />
                        <Toolbar.Button className={ACTION} onClick={() => setRuling(true)}>
                            <HugeiconsIcon icon={MagicWand01Icon} size={14} strokeWidth={2} />
                            <span className={LABEL}>{bulk.createRule}</span>
                        </Toolbar.Button>
                    </>
                ) : null}
                <Toolbar.Button className={ACTION} onClick={() => setConfirming(true)}>
                    <HugeiconsIcon icon={Delete02Icon} size={14} strokeWidth={2} />
                    <span className={LABEL}>{words.bulk.delete}</span>
                </Toolbar.Button>
                <Toolbar.Separator />
                <Toolbar.Button label={bulk.clear.value} onClick={onClear}>
                    <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
                </Toolbar.Button>
            </Toolbar>
            {pending && preview ? (
                <ConfirmDialog
                    action={preview.count > 0 ? words.filters.apply : bulk.clear}
                    body={changePreview(preview.counts)}
                    cancel={words.bulk.cancel}
                    onAction={preview.count > 0 ? apply : onClear}
                    onOpenChange={(open) => {
                        if (!open) {
                            setPending(null);
                        }
                    }}
                    open
                    title={pending.label}
                />
            ) : null}
            <RuleDialog onCreated={onClear} onOpenChange={setRuling} open={ruling} picked={picked} />
            <ConfirmDialog
                action={words.bulk.delete}
                body={words.bulk.deleteBody}
                cancel={words.bulk.cancel}
                onAction={() => {
                    setConfirming(false);
                    onDelete();
                }}
                onOpenChange={setConfirming}
                open={confirming}
                title={words.bulk.deleteTitle({ count })}
                tone="destructive"
            />
        </div>
    );
}
