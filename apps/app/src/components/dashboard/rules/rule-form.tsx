import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { useId } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { flowMotion } from "@/components/ui/flow-motion";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TAG_NAME_LIMIT } from "@/lib/rule-writes";
import type { Rule, ruleProblems } from "@/lib/rules";

import { Glyph } from "../accounts/glyph";
import { Pick, useCategoryNoun, useCategoryOptions } from "../transactions/entry-form-parts";
import { FIELDS, blankAction, blankCondition, fieldChanged, opsOf } from "./draft";
import type { Draft, DraftAction, DraftCondition } from "./draft";
import { FIGURE, NOTE } from "./parts";

const LABEL = "text-app-label mt-4.5 mb-2 flex flex-wrap items-center gap-2 font-medium";
const ERROR = "text-destructive text-app-caption -mt-0.5 mb-2";
const PICKS = "[&_button]:text-app-label [&_button]:font-medium";
const WRAP_PICK = "h-auto! min-w-0 py-2 text-start [&_span]:whitespace-normal! [&_span]:wrap-anywhere";
const REMOVE = "text-muted-foreground hover:text-foreground -mx-1.5";

type Problems = ReturnType<typeof ruleProblems>;

function Remove({ className = "", label, onClick }: { className?: string; label: string; onClick: () => void }) {
    return (
        <IconButton
            className={`${REMOVE} ${className}`}
            icon={Cancel01Icon}
            label={label}
            onClick={onClick}
            size="sm"
        />
    );
}

function Add({ children, onClick }: { children: ReactNode; onClick: () => void }) {
    return (
        <Button className="text-muted-foreground -ms-2" look="panel" onClick={onClick} size="sm" variant="ghost">
            <Glyph icon={Add01Icon} size={14} />
            {children}
        </Button>
    );
}

function ConditionRow({
    labelledBy,
    onChange,
    onRemove,
    problem,
    row,
}: {
    labelledBy: string;
    onChange: (row: DraftCondition) => void;
    onRemove: () => void;
    problem: boolean;
    row: DraftCondition;
}) {
    const { fields, ops, sheet } = useIntlayer("dashboard-rules");
    const amount = row.field === "amount";
    return (
        <>
            <div
                className={`${PICKS} mb-2 grid grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)_auto] items-center gap-2 sm:grid-cols-[128px_118px_minmax(0,1fr)_20px]`}
            >
                <Pick
                    className={WRAP_PICK}
                    labelledBy={labelledBy}
                    onPick={(value) => {
                        const field = FIELDS.find((each) => each === value);
                        if (field) {
                            onChange(fieldChanged(row, field));
                        }
                    }}
                    options={FIELDS.map((field) => ({ label: fields[field].value, value: field }))}
                    quiet={false}
                    value={row.field}
                />
                <Pick
                    className={WRAP_PICK}
                    labelledBy={labelledBy}
                    onPick={(value) => {
                        const op = opsOf(row.field).find((each) => each === value);
                        if (op) {
                            onChange({ ...row, op });
                        }
                    }}
                    options={opsOf(row.field).map((op) => ({ label: ops[op].value, value: op }))}
                    quiet={false}
                    value={row.op}
                />
                <Input
                    aria-invalid={problem || undefined}
                    aria-label={fields[row.field].value}
                    className={`${FIGURE} text-app-label! col-span-3 sm:col-span-1`}
                    inputMode={amount ? "decimal" : undefined}
                    look="panel"
                    onChange={(event) => onChange({ ...row, text: event.target.value })}
                    placeholder={amount ? "0.00" : sheet.valuePlaceholder.value}
                    value={row.text}
                />
                <Remove
                    className="col-start-3 row-start-1 sm:col-start-4"
                    label={sheet.removeCondition.value}
                    onClick={onRemove}
                />
            </div>
            {problem ? <p className={ERROR}>{amount ? sheet.errors.amount : sheet.errors.text}</p> : null}
        </>
    );
}

function ActionRow({
    canCategory,
    labelledBy,
    onChange,
    onRemove,
    problem,
    row,
    tagListId,
}: {
    canCategory: boolean;
    labelledBy: string;
    onChange: (row: DraftAction) => void;
    onRemove: () => void;
    problem: boolean;
    row: DraftAction;
    tagListId: string;
}) {
    const { sheet } = useIntlayer("dashboard-rules");
    const { ledger } = useDashboard();
    const spending = useCategoryOptions(ledger, false);
    const earning = useCategoryOptions(ledger, true);
    const categoryNoun = useCategoryNoun();
    const kinds = [
        ...(canCategory ? [{ label: sheet.setCategory.value, value: "category" }] : []),
        { label: sheet.addTag.value, value: "tag" },
    ];
    return (
        <>
            <div
                className={`${PICKS} mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[150px_minmax(0,1fr)_20px]`}
            >
                <Pick
                    className={WRAP_PICK}
                    labelledBy={labelledBy}
                    onPick={(value) => {
                        if (value === row.type) {
                            return;
                        }
                        onChange(
                            value === "category"
                                ? { categoryId: "", id: row.id, type: "category" }
                                : { id: row.id, name: "", type: "tag" }
                        );
                    }}
                    options={kinds}
                    quiet={false}
                    value={row.type}
                />
                {row.type === "category" ? (
                    <Pick
                        className={`${WRAP_PICK} col-span-2 sm:col-span-1`}
                        invalid={problem}
                        labelledBy={labelledBy}
                        noun={categoryNoun}
                        onPick={(categoryId) => onChange({ ...row, categoryId })}
                        options={[...spending, ...earning]}
                        placeholder={sheet.pickCategory.value}
                        quiet={false}
                        value={row.categoryId === "" ? null : row.categoryId}
                    />
                ) : (
                    <Input
                        aria-invalid={problem || undefined}
                        aria-label={sheet.addTag.value}
                        className="col-span-2 sm:col-span-1"
                        list={tagListId}
                        look="panel"
                        maxLength={TAG_NAME_LIMIT}
                        onChange={(event) => onChange({ ...row, name: event.target.value })}
                        placeholder={sheet.tagPlaceholder.value}
                        value={row.name}
                    />
                )}
                <Remove
                    className="col-start-2 row-start-1 sm:col-start-3"
                    label={sheet.removeAction.value}
                    onClick={onRemove}
                />
            </div>
            {problem ? (
                <p className={ERROR}>{row.type === "category" ? sheet.errors.category : sheet.errors.tag}</p>
            ) : null}
        </>
    );
}

export function BandRow({ children, line, title }: { children: ReactNode; line?: ReactNode; title: ReactNode }) {
    return (
        <div className="border-border -mx-6 flex min-h-14 items-center gap-4 border-t px-6 py-3">
            <div className="flex min-w-0 flex-col">
                <b className="text-app-body font-medium">{title}</b>
                {line ? <span className={NOTE}>{line}</span> : null}
            </div>
            <div className="ms-auto flex-none">{children}</div>
        </div>
    );
}

export function RuleForm({
    children,
    draft,
    onChange,
    others,
    problems,
    tagNames,
    whole,
}: {
    children: ReactNode;
    draft: Draft;
    onChange: (draft: Draft) => void;
    others: readonly Rule[];
    problems: Problems | null;
    tagNames: readonly string[];
    whole: boolean;
}) {
    const { columns, sheet } = useIntlayer("dashboard-rules");
    const nameId = useId();
    const labelId = useId();
    const tagListId = useId();
    const total = String(others.length + 1);
    const last = others.at(-1);
    const positions = Array.from({ length: others.length + 1 }, (_, index) => {
        const tail = index === others.length && !whole;
        const lastLabel = last ? sheet.lastAfter({ name: last.name }).value : sheet.first.value;
        return {
            label: tail ? lastLabel : sheet.positionOf({ count: total, position: String(index + 1) }).value,
            value: String(index),
        };
    });
    const hasCategory = draft.actions.some((action) => action.type === "category");
    return (
        <div className="min-w-0 pb-5" ref={flowMotion}>
            <label className={`${LABEL} mt-1`} htmlFor={nameId}>
                {sheet.name}
            </label>
            <Input
                aria-invalid={problems?.name ? true : undefined}
                autoComplete="off"
                id={nameId}
                look="panel"
                onChange={(event) => onChange({ ...draft, name: event.target.value })}
                placeholder={sheet.namePlaceholder.value}
                value={draft.name}
            />
            {problems?.name ? <p className={`${ERROR} mt-1.5`}>{sheet.errors.name}</p> : null}

            <div className={LABEL}>
                <span id={`${labelId}-when`}>{columns.when}</span>
                <Tabs
                    className="ml-auto"
                    onValueChange={(value) => onChange({ ...draft, match: value === "any" ? "any" : "all" })}
                    value={draft.match}
                >
                    <TabsList className="bg-app-rail gap-0.5 group-data-horizontal/tabs:h-7">
                        <TabsTrigger className="text-app-caption h-full flex-none px-2.5" value="all">
                            {sheet.all}
                        </TabsTrigger>
                        <TabsTrigger className="text-app-caption h-full flex-none px-2.5" value="any">
                            {sheet.any}
                        </TabsTrigger>
                    </TabsList>
                </Tabs>
            </div>
            {draft.conditions.map((row, index) => (
                <ConditionRow
                    key={row.id}
                    labelledBy={`${labelId}-when`}
                    onChange={(next) =>
                        onChange({
                            ...draft,
                            conditions: draft.conditions.map((each) => (each.id === row.id ? next : each)),
                        })
                    }
                    onRemove={() => {
                        const rest = draft.conditions.filter((each) => each.id !== row.id);
                        onChange({ ...draft, conditions: rest.length > 0 ? rest : [blankCondition()] });
                    }}
                    problem={Boolean(problems?.conditions[index])}
                    row={row}
                />
            ))}
            <Add onClick={() => onChange({ ...draft, conditions: [...draft.conditions, blankCondition()] })}>
                {sheet.addCondition}
            </Add>

            <div className={LABEL} id={`${labelId}-outcome`}>
                {columns.outcome}
            </div>
            {draft.actions.map((row, index) => (
                <ActionRow
                    canCategory={row.type === "category" || !hasCategory}
                    key={row.id}
                    labelledBy={`${labelId}-outcome`}
                    onChange={(next) =>
                        onChange({ ...draft, actions: draft.actions.map((each) => (each.id === row.id ? next : each)) })
                    }
                    onRemove={() => {
                        const rest = draft.actions.filter((each) => each.id !== row.id);
                        onChange({ ...draft, actions: rest.length > 0 ? rest : [blankAction({ actions: [] })] });
                    }}
                    problem={Boolean(problems?.actions[index])}
                    row={row}
                    tagListId={tagListId}
                />
            ))}
            <datalist id={tagListId}>
                {tagNames.map((name) => (
                    <option key={name} value={name}>
                        {name}
                    </option>
                ))}
            </datalist>
            <Add onClick={() => onChange({ ...draft, actions: [...draft.actions, blankAction(draft)] })}>
                {sheet.addAction}
            </Add>

            <div className={LABEL} id={`${labelId}-position`}>
                {sheet.position}
            </div>
            <div className={`${PICKS} min-w-0`}>
                <Pick
                    className={WRAP_PICK}
                    labelledBy={`${labelId}-position`}
                    onPick={(value) => onChange({ ...draft, position: Number(value) })}
                    options={positions}
                    quiet={false}
                    value={String(Math.min(draft.position, others.length))}
                />
            </div>
            {children}
        </div>
    );
}
