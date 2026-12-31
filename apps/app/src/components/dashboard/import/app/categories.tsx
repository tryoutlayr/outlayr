import { defaultChoices } from "@outlayr/importer/defaults";
import type { CategoryTarget, CategoryView, ImportChoices } from "@outlayr/importer/types";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Pick } from "@/components/ui/pick";
import type { PickOption } from "@/components/ui/pick";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

import { fill, IMPORT_APP_NAMES, parentName, targetName } from "./model";
import type { Draft } from "./model";
import { AppScreen, BarButton, DraftRail, ScreenTitle, SectionHead, StepNote, TABLE_BODY, TD, TH } from "./parts";

interface Props {
    draft: Draft;
    onBack: () => void;
    onChoices: (choices: ImportChoices) => void;
}

const valueOf = (target: CategoryTarget | undefined) => {
    switch (target?.kind) {
        case "existing": {
            return target.categoryId;
        }
        case "skip": {
            return "skip";
        }
        case "new": {
            return "new";
        }
        default: {
            return null;
        }
    }
};

const SEGMENT_TRIGGER = "text-app-label h-8 flex-1 rounded-app-sm px-2 font-medium max-sm:min-h-11";

function rowView(view: CategoryView): ReactNode {
    return <span className="min-w-0 wrap-anywhere whitespace-normal">{view.title}</span>;
}

export function Categories({ draft, onBack, onChoices }: Props) {
    const { bar, categories: copy } = useIntlayer("dashboard-import-app");
    const labelId = useId();
    const [tab, setTab] = useState<"expenses" | "income">("expenses");
    const { analysis, choices, ledger, snapshot } = draft;
    const app = IMPORT_APP_NAMES[draft.app];

    const switchMode = (categoryMode: ImportChoices["categoryMode"]) => {
        if (categoryMode === choices.categoryMode) {
            return;
        }
        const fresh = defaultChoices(snapshot, analysis, ledger, categoryMode);
        onChoices({ ...choices, budgets: fresh.budgets, categories: fresh.categories, categoryMode });
    };

    const howOf = (view: CategoryView) => {
        const target = choices.categories[view.uid];
        switch (target?.kind) {
            case "existing":
            case "preset": {
                return copy.matched.value;
            }
            case "sub": {
                return fill(copy.inParent.value, { parent: parentName(draft, target.parent) });
            }
            case "new": {
                return copy.newTag.value;
            }
            default: {
                return view.entryCount === 0 ? copy.noEntries.value : copy.left.value;
            }
        }
    };

    const choiceOf = (view: CategoryView) => {
        const target = choices.categories[view.uid];
        const actions: Record<string, () => void> = {};
        const set = (next: CategoryTarget) =>
            onChoices({ ...choices, categories: { ...choices.categories, [view.uid]: next } });
        const existing = ledger.categories.filter((category) => category.income === view.income && !category.parentId);
        const options: PickOption[] = [
            ...existing.map((category) => {
                actions[category.id] = () => set({ categoryId: category.id, kind: "existing" });
                return { label: category.name, value: category.id };
            }),
            { label: target?.kind === "new" ? view.title : copy.newCategory.value, value: "new" },
            { label: copy.leave.value, value: "skip" },
        ];
        actions.new = () => set({ kind: "new" });
        actions.skip = () => set({ kind: "skip" });
        let fallbackLabel: string | undefined;
        if (target?.kind === "preset" || target?.kind === "existing") {
            fallbackLabel = targetName(draft, view, target) ?? undefined;
        } else if (target?.kind === "sub") {
            fallbackLabel = parentName(draft, target.parent) || view.title;
        }
        return {
            actions,
            fallbackLabel,
            options,
            value: valueOf(target),
        };
    };

    const expenseRows = analysis.categories.filter((view) => !view.income);
    const incomeRows = analysis.categories.filter((view) => view.income);
    const shown = tab === "income" && incomeRows.length > 0 ? "income" : "expenses";
    const rows = shown === "income" ? incomeRows : expenseRows;

    return (
        <AppScreen
            bar={{
                actions: (
                    <BarButton onClick={onBack} variant="outline">
                        {bar.done}
                    </BarButton>
                ),
                onBack,
                phoneTitle: copy.title,
                title: app,
            }}
            rail={<DraftRail draft={draft} pageTitle={copy.title.value} />}
        >
            <ScreenTitle className="hidden @min-[56rem]:block">{copy.title}</ScreenTitle>
            <SectionHead title={copy.use} />
            <Tabs
                className="w-full"
                onValueChange={(value) => switchMode(value === "keep" ? "keep" : "match")}
                value={choices.categoryMode}
            >
                <TabsList
                    aria-label={copy.use.value}
                    className="bg-app-segment rounded-app-lg h-10 w-full p-1 max-sm:h-auto! max-sm:min-h-11"
                >
                    <TabsTrigger className={SEGMENT_TRIGGER} value="match">
                        {copy.outlayrs}
                    </TabsTrigger>
                    <TabsTrigger className={SEGMENT_TRIGGER} value="keep">
                        {copy.mine}
                    </TabsTrigger>
                </TabsList>
            </Tabs>
            <div className="mt-4">
                <Tabs
                    className="w-full"
                    onValueChange={(value) => setTab(value === "income" ? "income" : "expenses")}
                    value={shown}
                >
                    <TabsList
                        aria-label={copy.title.value}
                        className="bg-app-segment rounded-app-lg h-10 w-full p-1 max-sm:h-auto! max-sm:min-h-11"
                    >
                        <TabsTrigger className={SEGMENT_TRIGGER} value="expenses">
                            {copy.expenses}
                            <span className="dash-figure text-app-caption font-normal">{expenseRows.length}</span>
                        </TabsTrigger>
                        {incomeRows.length > 0 ? (
                            <TabsTrigger className={SEGMENT_TRIGGER} value="income">
                                {copy.income}
                                <span className="dash-figure text-app-caption font-normal">{incomeRows.length}</span>
                            </TabsTrigger>
                        ) : null}
                    </TabsList>
                </Tabs>
            </div>
            <div className="mt-4 min-w-0">
                <div className="hidden @min-[44rem]:block">
                    <Table>
                        <TableHeader>
                            <TableRow className="hover:bg-transparent">
                                <TableHead className={cn(TH, "w-[38%]")}>{fill(copy.inMm.value, { app })}</TableHead>
                                <TableHead className={cn(TH, "w-[16%]")}>{copy.entries}</TableHead>
                                <TableHead className={cn(TH, "w-[32%]")}>{copy.goesTo}</TableHead>
                                <TableHead className={cn(TH, "w-[14%]")}>{copy.how}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody className={TABLE_BODY}>
                            {rows.map((view) => {
                                const choice = choiceOf(view);
                                return (
                                    <TableRow className="hover:bg-transparent" key={view.uid}>
                                        <TableCell className={cn(TD, "py-2")} id={`${labelId}-${view.uid}`}>
                                            {rowView(view)}
                                        </TableCell>
                                        <TableCell className={cn(TD, "dash-figure text-app-label py-2")}>
                                            {view.entryCount}
                                        </TableCell>
                                        <TableCell className={cn(TD, "py-1.5")}>
                                            <Pick
                                                className="text-app-body h-auto min-h-8 w-[94%] justify-between whitespace-normal! max-sm:min-h-11"
                                                fallbackLabel={choice.fallbackLabel}
                                                labelledBy={`${labelId}-${view.uid}`}
                                                onPick={(value) => choice.actions[value]?.()}
                                                options={choice.options}
                                                quiet
                                                value={choice.value}
                                            />
                                        </TableCell>
                                        <TableCell className={cn(TD, "text-app-label py-2")}>{howOf(view)}</TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </div>
                <ul className="@min-[44rem]:hidden">
                    {rows.map((view) => {
                        const choice = choiceOf(view);
                        return (
                            <li className="border-app-rule border-b px-3 py-3" key={view.uid}>
                                <div className="flex min-w-0 items-baseline gap-3">
                                    <span
                                        className="text-app-body min-w-0 flex-1 font-medium"
                                        id={`${labelId}-phone-${view.uid}`}
                                    >
                                        {rowView(view)}
                                    </span>
                                    <span className="dash-figure text-muted-foreground text-app-label flex-none">
                                        {view.entryCount}
                                    </span>
                                </div>
                                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                    <span className="min-w-0 flex-1">
                                        <Pick
                                            className="text-app-body h-auto min-h-9 whitespace-normal! max-sm:min-h-11"
                                            fallbackLabel={choice.fallbackLabel}
                                            labelledBy={`${labelId}-phone-${view.uid}`}
                                            onPick={(value) => choice.actions[value]?.()}
                                            options={choice.options}
                                            quiet
                                            value={choice.value}
                                        />
                                    </span>
                                    <span className="text-muted-foreground text-app-caption max-w-1/2 wrap-anywhere">
                                        {howOf(view)}
                                    </span>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            </div>
            <StepNote>{copy.resetNote}</StepNote>
        </AppScreen>
    );
}
