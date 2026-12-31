import { useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { categoryOf, runOf } from "@/lib/rules";
import type { Change, Rule } from "@/lib/rules";

import { FlowDialog } from "../accounts/fields";
import type { RulesData } from "./data";
import { useCategoryLook } from "./parts";

function Shell({ children, onClose }: { children: ReactNode; onClose: () => void }) {
    return (
        <Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
            <DialogContent variant="inset" className="max-w-[min(28rem,calc(100vw-2rem))] wrap-anywhere" size="md">
                {children}
            </DialogContent>
        </Dialog>
    );
}

export function RunDialog(props: Parameters<typeof RunBody>[0]) {
    return (
        <Shell onClose={props.onClose}>
            <RunBody {...props} />
        </Shell>
    );
}

function Fact({ children, label }: { children: number; label: ReactNode }) {
    return (
        <div className="text-app-label flex min-h-9 items-baseline justify-between gap-2 border-b py-2 last:border-0">
            <span className="text-muted-foreground min-w-0 wrap-anywhere">{label}</span>
            <span className="dash-figure flex-none">{children}</span>
        </div>
    );
}

function RunBody({
    data,
    onClose,
    onRun,
    rule,
}: {
    data: RulesData;
    onClose: () => void;
    onRun: (changes: readonly Change[]) => void;
    rule: Rule | null;
}) {
    const { cancel, run } = useIntlayer("dashboard-rules");
    const look = useCategoryLook();
    const [keepFilled, setKeepFilled] = useState(true);
    const switchId = useId();
    const rules = rule ? [rule] : data.book.rules.filter((each) => each.on);
    const live = new Set(data.tagNames.keys());
    const { changes, kept, matched, right } = runOf(rules, data.entries, data.kinds, live, keepFilled);
    const categoryId = rule ? categoryOf(rule) : null;
    const category = categoryId === null ? null : (look(categoryId)?.name ?? null);
    const count = changes.length;
    return (
        <FlowDialog label={rule ? run.title({ name: rule.name }) : run.titleAll({ count: String(rules.length) })}>
            <DialogBody className="gap-3">
                <div>
                    <Fact label={run.match}>{matched.length}</Fact>
                    <Fact label={category === null ? run.alreadyRight : run.already({ category })}>{right}</Fact>
                    {kept > 0 ? <Fact label={run.skipped}>{kept}</Fact> : null}
                    <Fact label={category === null ? run.change : run.changeTo({ category })}>{count}</Fact>
                </div>
                <div className="flex items-center justify-between gap-4">
                    <label className="text-app-body font-medium" htmlFor={switchId}>
                        {run.skip}
                    </label>
                    <Switch checked={keepFilled} id={switchId} onCheckedChange={setKeepFilled} />
                </div>
            </DialogBody>
            <DialogFooter>
                <Button look="panel" onClick={onClose} variant="secondary">
                    {cancel}
                </Button>
                <Button
                    disabled={count === 0}
                    look="panel"
                    onClick={() => {
                        onRun(changes);
                        onClose();
                    }}
                >
                    {count === 0 ? run.nothing : null}
                    {count === 1 ? run.confirmOne : null}
                    {count > 1 ? run.confirm({ count: String(count) }) : null}
                </Button>
            </DialogFooter>
        </FlowDialog>
    );
}

export function DuplicateDialog(props: Parameters<typeof DuplicateBody>[0]) {
    return (
        <Shell onClose={props.onClose}>
            <DuplicateBody {...props} />
        </Shell>
    );
}

function DuplicateBody({
    onClose,
    onDuplicate,
    rule,
}: {
    onClose: () => void;
    onDuplicate: (copy: Pick<Rule, "name" | "on">) => void;
    rule: Rule;
}) {
    const { cancel, copyOf, duplicateRule, menu, sheet } = useIntlayer("dashboard-rules");
    const [name, setName] = useState(() => copyOf({ name: rule.name }).value);
    const [on, setOn] = useState(rule.on);
    const [invalid, setInvalid] = useState(false);
    const sent = useRef(false);
    const nameRef = useRef<HTMLInputElement>(null);
    const formId = useId();
    const nameId = useId();
    const errorId = useId();
    const switchId = useId();
    return (
        <FlowDialog label={duplicateRule}>
            <DialogBody className="gap-3">
                <form
                    className="flex flex-col gap-3"
                    id={formId}
                    noValidate
                    onSubmit={(event) => {
                        event.preventDefault();
                        const trimmed = name.trim();
                        if (trimmed === "") {
                            setInvalid(true);
                            nameRef.current?.focus();
                            return;
                        }
                        if (sent.current) {
                            return;
                        }
                        sent.current = true;
                        onDuplicate({ name: trimmed, on });
                    }}
                >
                    <div className="flex min-w-0 flex-col gap-1.5">
                        <label className="text-app-label font-medium" htmlFor={nameId}>
                            {sheet.name}
                        </label>
                        <Input
                            aria-describedby={invalid ? errorId : undefined}
                            aria-invalid={invalid ? true : undefined}
                            autoComplete="off"
                            id={nameId}
                            look="panel"
                            onChange={(event) => {
                                setName(event.target.value);
                                setInvalid(false);
                            }}
                            ref={nameRef}
                            value={name}
                        />
                        {invalid ? (
                            <p className="text-destructive text-app-caption" id={errorId} role="alert">
                                {sheet.errors.name}
                            </p>
                        ) : null}
                    </div>
                    <div className="flex min-h-9 items-center justify-between gap-4">
                        <label className="text-app-body min-w-0 font-medium" htmlFor={switchId}>
                            {sheet.on}
                        </label>
                        <Switch checked={on} id={switchId} onCheckedChange={setOn} />
                    </div>
                </form>
            </DialogBody>
            <DialogFooter>
                <Button look="panel" onClick={onClose} variant="secondary">
                    {cancel}
                </Button>
                <Button form={formId} look="panel" type="submit">
                    {menu.duplicate}
                </Button>
            </DialogFooter>
        </FlowDialog>
    );
}

export function DeleteDialog(props: Parameters<typeof DeleteBody>[0]) {
    return (
        <Shell onClose={props.onClose}>
            <DeleteBody {...props} />
        </Shell>
    );
}

function DeleteBody({
    count,
    onClose,
    onDelete,
    rule,
}: {
    count: number;
    onClose: () => void;
    onDelete: () => void;
    rule: Rule;
}) {
    const { cancel, deleteRule } = useIntlayer("dashboard-rules");
    return (
        <FlowDialog label={deleteRule.title({ name: rule.name })}>
            <DialogBody>
                <DialogDescription className="text-wrap">
                    {count === 0 ? deleteRule.bodyNone : null}
                    {count === 1 ? deleteRule.bodyOne : null}
                    {count > 1 ? deleteRule.body({ count: String(count) }) : null}
                </DialogDescription>
            </DialogBody>
            <DialogFooter>
                <Button look="panel" onClick={onClose} variant="secondary">
                    {cancel}
                </Button>
                <Button
                    look="panel"
                    onClick={() => {
                        onDelete();
                        onClose();
                    }}
                    variant="destructive"
                >
                    {deleteRule.confirm}
                </Button>
            </DialogFooter>
        </FlowDialog>
    );
}
