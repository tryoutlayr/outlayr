import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { accountLook } from "@outlayr/money/ledger-log";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { AccountTile, MerchantTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogFrame } from "@/components/ui/dialog";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Pick } from "@/components/ui/pick";
import { recordBooks, tagBooks as tagBooksOf } from "@/lib/ledger-db";
import { photoSrc } from "@/lib/photo-src";
import { ruleFromPicks, selectionSeedOf } from "@/lib/rule-from-selection";
import type { TextSeed } from "@/lib/rule-from-selection";
import { appliedRun } from "@/lib/rule-writes";
import { removed, ruleProblems, runOf, saved } from "@/lib/rules";

import type { FoldedRow } from "../home/rows";
import { useRulesData, useRuleWrites } from "../rules/data";
import { useCategoryLook } from "../rules/parts";
import { merchantOf, useCategoryOptions } from "./entry-form-parts";
import { entryNotices } from "./use-delete";

const ROW = "border-app-rule flex min-h-11 flex-wrap items-center gap-2 border-b py-2 last:border-b-0";
const LABEL = "text-muted-foreground text-app-label w-20 shrink-0";
const CHIP =
    "border-app-rule rounded-app-sm text-app-label inline-flex min-h-app-control-sm max-w-full wrap-anywhere items-center gap-1.5 border px-2.5 font-medium";
const SECTION = "text-app-label text-muted-foreground";
const TEXT_OPS = ["is", "contains", "startsWith"] as const satisfies readonly TextSeed["op"][];

interface TextPick extends TextSeed {
    checked: boolean;
}

function Row({
    checked,
    children,
    disabled = false,
    label,
    labelId,
    onChecked,
}: {
    checked: boolean;
    children: ReactNode;
    disabled?: boolean;
    label: string;
    /** Set it when a picker in the row is named by the row's label too. */
    labelId?: string;
    onChecked?: (checked: boolean) => void;
}) {
    const ownId = useId();
    const id = labelId ?? ownId;
    return (
        <div className={ROW}>
            {onChecked ? (
                <Checkbox
                    aria-labelledby={id}
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={(next) => onChecked(next === true)}
                    size="sm"
                />
            ) : null}
            <span className={LABEL} id={id}>
                {label}
            </span>
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">{children}</div>
        </div>
    );
}

function TextRow({
    imageUrl,
    label,
    onChange,
    pick,
}: {
    imageUrl: string | undefined;
    label: string;
    onChange: (pick: TextPick) => void;
    pick: TextPick;
}) {
    const { ops } = useIntlayer("dashboard-rules");
    const labelId = useId();
    const options = TEXT_OPS.map((op) => ({ label: ops[op].value, value: op }));
    return (
        <Row
            checked={pick.checked}
            label={label}
            labelId={labelId}
            onChecked={(checked) => onChange({ ...pick, checked })}
        >
            <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                <Pick
                    className="w-auto"
                    labelledBy={labelId}
                    onPick={(next) => {
                        const op = TEXT_OPS.find((each) => each === next);
                        if (op) {
                            onChange({ ...pick, op });
                        }
                    }}
                    options={options}
                    value={pick.op}
                />
                <span className={`${CHIP} min-w-0`}>
                    {pick.op === "is" && pick.field === "merchant" ? (
                        <MerchantTile imageUrl={imageUrl} name={pick.value} size="sm" />
                    ) : null}
                    <span className="wrap-anywhere">{pick.value}</span>
                </span>
            </div>
        </Row>
    );
}

interface RuleFormProps {
    onCreated: () => void;
    onDone: () => void;
    onOpenChange: (open: boolean) => void;
    open: boolean;
    picked: readonly FoldedRow[];
}

function RuleForm({ onCreated, onDone, onOpenChange, open, picked }: RuleFormProps) {
    const formId = useId();
    const words = useIntlayer("dashboard-transactions");
    const { ops } = useIntlayer("dashboard-rules");
    const { rule: copy } = words;
    const { locale } = useLocale();
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const data = useRulesData();
    const writes = useRuleWrites(entryNotices);
    const committer = useLedgerCommitter(entryNotices);
    const look = useCategoryLook();
    const expense = useCategoryOptions(ledger, false);
    const income = useCategoryOptions(ledger, true);
    const [seed] = useState(() =>
        selectionSeedOf(
            data.entries,
            picked.map((row) => ({ accountId: "fromId" in row ? null : row.accountId, id: row.id })),
            data.kinds
        )
    );
    const [id] = useState(() => crypto.randomUUID());
    const [merchant, setMerchant] = useState(() =>
        seed.merchant ? { ...seed.merchant, checked: seed.merchant.shared } : null
    );
    const [details, setDetails] = useState(() =>
        seed.description ? { ...seed.description, checked: seed.description.shared } : null
    );
    const [categoryId, setCategoryId] = useState(seed.category?.value ?? null);
    const [categoryOn, setCategoryOn] = useState(seed.category?.shared ?? false);
    const [tags, setTags] = useState(() => seed.tags.map((tag) => ({ checked: tag.shared, tagId: tag.value })));
    const [past, setPast] = useState(false);
    const [tried, setTried] = useState(false);
    const subject = merchant?.value ?? details?.value ?? "";
    const startName = () => {
        const category = seed.category ? (look(seed.category.value)?.name ?? "") : "";
        if (subject !== "" && category !== "" && seed.category?.shared) {
            return copy.nameOf({ category, subject }).value;
        }
        return subject || category;
    };
    const [name, setName] = useState(startName);
    const rule = ruleFromPicks(
        {
            categoryId: categoryOn ? categoryId : null,
            conditions: [merchant, details].flatMap((pick) => (pick?.checked ? [pick] : [])),
            name,
            tagIds: tags.flatMap((tag) => (tag.checked ? [tag.tagId] : [])),
        },
        id
    );
    const problems = ruleProblems(rule);
    const live = new Set(data.tagNames.keys());
    const changes = problems.none === null ? runOf([rule], data.entries, data.kinds, live).changes : [];
    const kinds = new Set(seed.covered.map((entry) => entry.income));
    const categories = [...(kinds.has(false) ? expense : []), ...(kinds.has(true) ? income : [])];
    const account = ledger.books.accounts.find((row) => row.localId === seed.accountId);
    const imageUrl = photoSrc(
        seed.covered.find((entry) => entry.imageKey !== null && entry.note.trim() !== "")?.imageKey
    );
    const spare = [...data.tagNames].filter(([tagId]) => !tags.some((tag) => tag.tagId === tagId));
    const list = (items: readonly string[]) => new Intl.ListFormat(locale, { type: "conjunction" }).format(items);
    const summary = () => {
        if (problems.none !== null) {
            return copy.invalid.value;
        }
        const when = rule.conditions.map((condition) => {
            const field = condition.field === "merchant" ? copy.subjectMerchant.value : copy.subjectDescription.value;
            return `${field} ${ops[condition.op].value} ${condition.value}`;
        });
        const then = rule.actions.map((action) =>
            action.type === "category"
                ? (look(action.categoryId)?.name ?? "")
                : `#${data.tagNames.get(action.tagId) ?? ""}`
        );
        const line = copy.summary({ actions: list(then), conditions: list(when) }).value;
        if (!past || changes.length === 0) {
            return line;
        }
        const now =
            changes.length === 1
                ? copy.summaryPastOne.value
                : copy.summaryPast({ count: String(changes.length) }).value;
        return `${line} ${now}`;
    };
    const create = () => {
        setTried(true);
        if (problems.count > 0) {
            return;
        }
        writes.update((book) => saved(book, rule, Number.POSITIVE_INFINITY));
        const undoRule = () => {
            writes.update((book) => removed(book, rule.id));
        };
        if (past && changes.length > 0) {
            const current = committer.current();
            const { rows } = appliedRun(
                current,
                tagBooksOf(db),
                recordBooks(db),
                changes,
                (values) => words.form.feeNote({ merchant: merchantOf(current, values) }).value
            );
            committer.commitWithUndo(rows, {
                detail:
                    changes.length === 1
                        ? copy.pastDoneOne.value
                        : copy.pastDone({ count: String(changes.length) }).value,
                failed: words.form.saveFailed.value,
                onUndone: undoRule,
                text: copy.created.value,
            });
        } else {
            committer.notify({ detail: rule.name, onUndo: undoRule, text: copy.created.value });
        }
        onDone();
        onCreated();
    };
    const total = picked.length;
    const covered = seed.covered.length;
    const from = () => {
        if (covered < total) {
            return copy.fromSome({ count: String(covered), total: String(total) });
        }
        return covered === 1 ? copy.fromOne : copy.from({ count: String(covered) });
    };
    return (
        <DialogFrame
            description={from()}
            footer={
                <>
                    <Button onClick={onDone} type="button" variant="secondary">
                        {copy.cancel}
                    </Button>
                    <Button form={formId} type="submit">
                        {copy.create}
                    </Button>
                </>
            }
            onOpenChange={(next) => {
                if (!next) {
                    onOpenChange(false);
                }
            }}
            open={open}
            title={copy.create}
        >
            <form
                className="flex flex-col gap-4"
                id={formId}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    create();
                }}
            >
                <label className="flex flex-col gap-1.5">
                    <span className="text-app-label text-muted-foreground">{copy.name}</span>
                    <Input
                        aria-invalid={tried && problems.name !== null ? true : undefined}
                        autoFocus
                        maxLength={60}
                        onChange={(event) => setName(event.target.value)}
                        value={name}
                    />
                    {tried && problems.name !== null ? (
                        <span className="text-destructive text-app-label" role="alert">
                            {copy.nameRequired}
                        </span>
                    ) : null}
                </label>
                <section className="flex flex-col">
                    <p className={SECTION}>{copy.when}</p>
                    {merchant ? (
                        <TextRow
                            imageUrl={imageUrl}
                            label={copy.merchant.value}
                            onChange={setMerchant}
                            pick={merchant}
                        />
                    ) : null}
                    {details ? (
                        <TextRow
                            imageUrl={undefined}
                            label={copy.description.value}
                            onChange={setDetails}
                            pick={details}
                        />
                    ) : null}
                    {account ? (
                        <Row checked={false} disabled label={copy.account.value}>
                            <span className={CHIP}>
                                <AccountTile account={accountLook(account)} size="sm" />
                                {account.name}
                            </span>
                            <span className="text-muted-foreground text-app-label">{copy.accountNote}</span>
                        </Row>
                    ) : null}
                </section>
                <section className="flex flex-col">
                    <p className={SECTION}>{copy.outcome}</p>
                    <Row
                        checked={categoryOn}
                        disabled={categoryId === null}
                        label={copy.category.value}
                        labelId={`${formId}-category`}
                        onChecked={setCategoryOn}
                    >
                        <Pick
                            className="w-auto max-w-full"
                            labelledBy={`${formId}-category`}
                            onPick={(next) => {
                                setCategoryId(next);
                                setCategoryOn(true);
                            }}
                            options={categories}
                            placeholder={copy.category.value}
                            value={categoryId}
                        />
                    </Row>
                    {tags.map((tag) => (
                        <Row
                            checked={tag.checked}
                            key={tag.tagId}
                            label={copy.tag.value}
                            onChecked={(checked) =>
                                setTags((current) =>
                                    current.map((each) => (each.tagId === tag.tagId ? { ...each, checked } : each))
                                )
                            }
                        >
                            <span className={CHIP}>
                                <span className="text-muted-foreground font-mono">#</span>
                                {data.tagNames.get(tag.tagId)}
                            </span>
                        </Row>
                    ))}
                    {spare.length > 0 ? (
                        <div className={ROW}>
                            <span className={LABEL} />
                            <div className="flex min-w-0 flex-1 justify-end">
                                <DropdownMenu>
                                    <DropdownMenuTrigger render={<Button size="sm" type="button" variant="outline" />}>
                                        <HugeiconsIcon icon={Add01Icon} size={14} strokeWidth={2} />
                                        {copy.addTag}
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="max-h-80" sideOffset={6}>
                                        {spare.map(([tagId, tagName]) => (
                                            <DropdownMenuItem
                                                key={tagId}
                                                onClick={() =>
                                                    setTags((current) => [...current, { checked: true, tagId }])
                                                }
                                            >
                                                <span className="text-muted-foreground font-mono">#</span>
                                                {tagName}
                                            </DropdownMenuItem>
                                        ))}
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                        </div>
                    ) : null}
                </section>
                {changes.length > 0 ? (
                    <label className="text-app-body flex items-center gap-2.5">
                        <Checkbox checked={past} onCheckedChange={(next) => setPast(next === true)} size="sm" />
                        {changes.length === 1 ? copy.pastOne : copy.past({ count: String(changes.length) })}
                    </label>
                ) : null}
                <p
                    aria-live="polite"
                    className={`text-app-label ${tried && problems.count > 0 ? "text-destructive" : "text-muted-foreground"}`}
                >
                    {summary()}
                </p>
            </form>
        </DialogFrame>
    );
}

export interface RuleDialogProps {
    onCreated: () => void;
    onOpenChange: (open: boolean) => void;
    open: boolean;
    picked: readonly FoldedRow[];
}

export function RuleDialog({ onCreated, onOpenChange, open, picked }: RuleDialogProps) {
    const [seenOpen, setSeenOpen] = useState(open);
    const [round, setRound] = useState(0);
    if (open && !seenOpen) {
        setSeenOpen(true);
        setRound((count) => count + 1);
    }
    if (!open && seenOpen) {
        setSeenOpen(false);
    }
    if (!open && round === 0) {
        return null;
    }
    return (
        <RuleForm
            key={round}
            onCreated={onCreated}
            onDone={() => onOpenChange(false)}
            onOpenChange={onOpenChange}
            open={open}
            picked={picked}
        />
    );
}
