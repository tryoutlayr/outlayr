import { useId } from "react";
import { useIntlayer } from "react-intlayer";

import { Radio, RadioGroup } from "@/components/ui/radio";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { categoryOf, skipConditionOf, tagsOf } from "@/lib/rules";
import type { Conflict, ConflictChoice } from "@/lib/rules";

import { Empty } from "../home/empty";
import type { RulesData } from "./data";
import { CategoryBadge, FIGURE, HEAD, LIT, NOTE, TagMarks, useCategoryLook, useShortDay } from "./parts";

const CELL = "h-12 px-3 py-1 align-middle first:ps-4 last:pe-4";

export type ConflictChoices = Readonly<Record<string, ConflictChoice>>;

function Option({
    choice,
    line,
    picked,
    title,
}: {
    choice: ConflictChoice;
    line: string;
    picked: ConflictChoice;
    title: string;
}) {
    const id = useId();
    return (
        <label
            className={`flex cursor-pointer items-start gap-3 border-t px-4 py-3 ${picked === choice ? LIT : "hover:bg-app-hover"}`}
            htmlFor={id}
        >
            <Radio className="mt-0.5" id={id} value={choice} />
            <span className="flex min-w-0 flex-col">
                <b className="text-app-body font-medium wrap-anywhere">{title}</b>
                <span className={`${NOTE} wrap-anywhere`}>{line}</span>
            </span>
        </label>
    );
}

function ConflictBlock({
    choice,
    conflict,
    data,
    onChoose,
}: {
    choice: ConflictChoice;
    conflict: Conflict;
    data: RulesData;
    onChoose: (choice: ConflictChoice) => void;
}) {
    const { columns, conflicts } = useIntlayer("dashboard-rules");
    const { money } = useDisplayFormat();
    const shortDay = useShortDay();
    const look = useCategoryLook();
    const { entries, first, second } = conflict;
    const position = (id: string) => data.book.rules.findIndex((rule) => rule.id === id) + 1;
    const firstCategory = categoryOf(first);
    const secondCategory = categoryOf(second);
    const nameOf = (id: string | null) => (id === null ? "" : (look(id)?.name ?? ""));
    const tags = [...new Set([...tagsOf(first), ...tagsOf(second)])];
    const secondTags = tagsOf(second)
        .flatMap((id) => {
            const name = data.tagNames.get(id);
            return name === undefined ? [] : [`#${name}`];
        })
        .join(", ");
    const skip = skipConditionOf(first, second);
    const count = String(entries.length);
    const names = { first: first.name, second: second.name };
    return (
        <section className="border-border border-t first:border-t-0">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-4 pt-4 pb-3">
                <h3 className="text-app-body min-w-0 font-medium wrap-anywhere">
                    {entries.length === 1 ? conflicts.bothOne(names) : conflicts.both({ ...names, count })}
                </h3>
                <span className="text-app-warn text-app-label min-w-0 font-medium wrap-anywhere">
                    {conflicts.or({ first: nameOf(firstCategory), second: nameOf(secondCategory) })}
                </span>
            </div>
            <Table className="w-full table-fixed" containerClassName="overflow-hidden" variant="flush">
                <TableHeader>
                    <TableRow className="hover:bg-transparent">
                        <TableHead className={`${HEAD} w-20 max-sm:hidden`} scope="col">
                            {columns.date}
                        </TableHead>
                        <TableHead className={HEAD} scope="col">
                            {columns.description}
                        </TableHead>
                        <TableHead align="end" className={`${HEAD} w-40 max-sm:hidden`} scope="col">
                            {columns.amount}
                        </TableHead>
                        <TableHead className={`${HEAD} hidden w-[17%] xl:table-cell`} scope="col">
                            {position(first.id)} · {first.name}
                        </TableHead>
                        <TableHead className={`${HEAD} hidden w-[17%] xl:table-cell`} scope="col">
                            {position(second.id)} · {second.name}
                        </TableHead>
                        <TableHead className={`${HEAD} w-[38%] sm:w-[24%]`} scope="col">
                            {columns.result}
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {entries.map((entry) => (
                        <TableRow className="hover:bg-transparent" key={entry.id}>
                            <TableCell className={`${CELL} ${FIGURE} text-muted-foreground max-sm:hidden`}>
                                <span className="text-app-body">{shortDay(entry.day)}</span>
                            </TableCell>
                            <TableCell className={CELL}>
                                <span className="text-app-body block min-w-0 wrap-anywhere">
                                    {entry.details || entry.note}
                                </span>
                                <span className="text-muted-foreground text-app-caption mt-0.5 flex flex-wrap items-baseline gap-x-1.5 sm:hidden">
                                    <span className="dash-figure whitespace-nowrap">{shortDay(entry.day)}</span>
                                    <span aria-hidden>·</span>
                                    <span
                                        className={`dash-figure whitespace-nowrap ${entry.income ? "text-app-income" : "text-app-spend"}`}
                                    >
                                        {money(entry.income ? entry.amount : -entry.amount, entry.currency)}
                                    </span>
                                </span>
                            </TableCell>
                            <TableCell align="end" className={`${CELL} ${FIGURE} max-sm:hidden`}>
                                <span
                                    className={`text-app-body ${entry.income ? "text-app-income" : "text-app-spend"}`}
                                >
                                    {money(entry.income ? entry.amount : -entry.amount, entry.currency)}
                                </span>
                            </TableCell>
                            <TableCell className={`${CELL} hidden xl:table-cell`}>
                                <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                                    <CategoryBadge id={firstCategory} />
                                    <TagMarks ids={tagsOf(first)} names={data.tagNames} />
                                </span>
                            </TableCell>
                            <TableCell className={`${CELL} hidden xl:table-cell`}>
                                <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                                    <CategoryBadge id={secondCategory} />
                                    <TagMarks ids={tagsOf(second)} names={data.tagNames} />
                                </span>
                            </TableCell>
                            <TableCell className={CELL}>
                                <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
                                    <CategoryBadge id={firstCategory} />
                                    <TagMarks ids={tags} names={data.tagNames} />
                                </span>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
            <RadioGroup
                className="gap-0"
                onValueChange={(value) => {
                    const next = (["first", "second", "skip", "leave"] as const).find((each) => each === value);
                    if (next) {
                        onChoose(next);
                    }
                }}
                value={choice}
            >
                <Option
                    choice="first"
                    line={
                        secondTags === ""
                            ? conflicts.firstLine({ category: nameOf(firstCategory), first: first.name }).value
                            : conflicts.firstLineTags({
                                  category: nameOf(firstCategory),
                                  first: first.name,
                                  second: second.name,
                                  tags: secondTags,
                              }).value
                    }
                    picked={choice}
                    title={conflicts.orderTitle({ name: first.name }).value}
                />
                <Option
                    choice="second"
                    line={
                        entries.length === 1
                            ? conflicts.secondLineOne({ category: nameOf(secondCategory) }).value
                            : conflicts.secondLine({ category: nameOf(secondCategory), count }).value
                    }
                    picked={choice}
                    title={conflicts.orderTitle({ name: second.name }).value}
                />
                {skip && skip.field !== "amount" ? (
                    <Option
                        choice="skip"
                        line={
                            secondTags === ""
                                ? conflicts.skipLine({ name: second.name }).value
                                : conflicts.skipLineTags({ name: second.name, tags: secondTags }).value
                        }
                        picked={choice}
                        title={conflicts.skipTitle({ name: second.name, value: skip.value }).value}
                    />
                ) : null}
                <Option
                    choice="leave"
                    line={conflicts.leaveLine.value}
                    picked={choice}
                    title={conflicts.leaveTitle.value}
                />
            </RadioGroup>
        </section>
    );
}

export function ConflictList({
    choices,
    data,
    onChoose,
}: {
    choices: ConflictChoices;
    data: RulesData;
    onChoose: (key: string, choice: ConflictChoice) => void;
}) {
    const { conflicts } = useIntlayer("dashboard-rules");
    if (data.conflicts.length === 0) {
        return <Empty body={conflicts.emptyLine} kind="panel" title={conflicts.emptyTitle} />;
    }
    return data.conflicts.map((conflict) => (
        <ConflictBlock
            choice={choices[conflict.key] ?? "first"}
            conflict={conflict}
            data={data}
            key={conflict.key}
            onChoose={(choice) => onChoose(conflict.key, choice)}
        />
    ));
}
