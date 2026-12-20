import { pageRanges } from "@outlayr/money/page-ranges";
import type { ReactNode } from "react";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AccountChoice } from "@/lib/import-plan";
import { useShowMore } from "@/lib/show-more";
import { cn } from "@/lib/utils";

import type { AiRefusal } from "./ai";
import type { Draft, DraftStore } from "./draft";
import { AccountPick, DraftMeta, draftName } from "./file-parts";
import { FileShell, fileSteps, railSteps, StepFooter, StepTitle, useFileStepLabels } from "./file-shell";
import type { FileModel, GroupView } from "./model";
import { SOURCE_ICON } from "./parts";
import { ReviewCategoryPick } from "./review-category";

export type AiStatus = { kind: "answered"; sent: number } | { kind: "asking" } | { kind: "failed"; reason: AiRefusal };

type Filter = "ai" | "all" | "matched" | "pick";

const PAGE = 15;
const TH = "text-app-muted text-app-label h-10 px-3 font-medium";
const TD = "h-[46px] px-3 py-1 align-middle";
const SEGMENT_TRIGGER =
    "text-app-label text-muted-foreground data-active:text-app-ink h-full flex-1 rounded-app-sm px-2 font-medium max-sm:min-h-11";

const filterOf = (group: GroupView): Exclude<Filter, "all"> => {
    if (group.choice.kind === "none") {
        return "pick";
    }
    return group.found === "ai" ? "ai" : "matched";
};

const REASON_LINE = {
    aiOff: "aiOffLine",
    offline: "offlineLine",
    providerError: "providerLine",
    rateLimited: "rateLimitLine",
    timeout: "timeoutLine",
} as const;

const NEW_ACCOUNT = "new:account";
const NEW_CARD = "new:card";
const SKIP = "skip";

const pickValue = (choice: AccountChoice, picked: boolean) => {
    if (!picked) {
        return null;
    }
    if (choice.kind === "existing") {
        return choice.id;
    }
    return choice.kind === "skip" ? SKIP : `new:${choice.type}`;
};

const choiceOf = (value: string): AccountChoice => {
    if (value === NEW_ACCOUNT) {
        return { kind: "new", type: "account" };
    }
    if (value === NEW_CARD) {
        return { kind: "new", type: "card" };
    }
    return value === SKIP ? { kind: "skip" } : { id: value, kind: "existing" };
};

function PrepLine({ label, value }: { label: ReactNode; value: ReactNode }) {
    return (
        <div className="border-app-rule text-app-label flex min-h-[44px] items-center gap-3 border-b">
            <span className="text-muted-foreground min-w-0 flex-1 wrap-anywhere">{label}</span>
            <span className="dash-figure text-app-ink flex-none whitespace-nowrap">{value}</span>
        </div>
    );
}

function Preparing({ ai, draft, model }: { ai: AiStatus; draft: Draft; model: FileModel }) {
    const { resolve, upload } = useIntlayer("dashboard-import");
    const matched = model.groups.filter((group) => group.found !== "none" && group.found !== "ai").length;
    let asked: ReactNode = resolve.asking;
    if (ai.kind === "answered") {
        asked = String(ai.sent);
    } else if (ai.kind === "failed") {
        asked = resolve.unavailableValue;
    }
    return (
        <div className="min-w-0">
            <h3 className="text-app-title text-app-ink mb-2 leading-6 font-semibold">{resolve.preparing}</h3>
            <div className="border-app-rule border-t">
                <PrepLine
                    label={resolve.readFile}
                    value={resolve.readRows({ count: model.rows.length + model.faulty.length })}
                />
                <PrepLine label={resolve.matchedOnDevice} value={String(matched)} />
                <PrepLine label={resolve.askedModel} value={asked} />
                <PrepLine label={resolve.aiInput} value={resolve.aiInputValue} />
            </div>
            {draft.source === "pdf" ? (
                <p className="border-app-rule text-muted-foreground text-app-caption mt-4 border-t pt-3 leading-5 wrap-anywhere">
                    {upload.privacyPdf}
                </p>
            ) : null}
        </div>
    );
}

function AccountsFound({ draft, model, store }: { draft: Draft; model: FileModel; store: DraftStore }) {
    const { resolve } = useIntlayer("dashboard-import");
    const extra = [
        { label: resolve.newAccount.value, value: NEW_ACCOUNT },
        { label: resolve.newCard.value, value: NEW_CARD },
        { label: resolve.leaveOut.value, value: SKIP },
    ];
    if (model.accounts.length === 0) {
        return null;
    }
    return (
        <div className="mb-4 min-w-0">
            <h3 className="text-app-title text-app-ink mb-2 leading-6 font-semibold">{resolve.accountsFound}</h3>
            <div className="divide-app-rule border-app-rule flex flex-col divide-y border-y">
                {model.accounts.map((account) => (
                    <div className="flex min-w-0 items-center gap-3 py-3" key={account.value}>
                        <div className="min-w-0 flex-1">
                            <b className="text-app-body text-app-ink block leading-5 font-medium wrap-anywhere">
                                {account.value}
                            </b>
                            <small className="text-muted-foreground text-app-label block leading-5">
                                {account.count === 1 ? resolve.oneRow : resolve.rowsCount({ count: account.count })}
                            </small>
                        </div>
                        <span className="w-44 min-w-0 flex-none max-sm:w-36">
                            <AccountPick
                                editKey={account.value}
                                extra={extra}
                                onPick={(value) =>
                                    store.change({ accounts: { ...draft.accounts, [account.value]: choiceOf(value) } })
                                }
                                placeholder={resolve.pickAccount.value}
                                value={pickValue(account.choice, account.picked)}
                            />
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}

function StatusRow({ ai, onRetryAi, onTurnOnAi }: { ai: AiStatus; onRetryAi: () => void; onTurnOnAi: () => void }) {
    const { resolve, retry } = useIntlayer("dashboard-import");
    if (ai.kind === "answered") {
        return null;
    }
    let line: ReactNode = resolve.askingKeep;
    if (ai.kind === "failed") {
        line = resolve[REASON_LINE[ai.reason]];
    }
    return (
        <div className="border-app-rule mb-4 flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b pb-3">
            <p className="text-app-body text-app-ink min-w-0 flex-1 leading-5 wrap-anywhere">{line}</p>
            {ai.kind === "failed" ? (
                <Button
                    className="max-sm:min-h-11"
                    onClick={ai.reason === "aiOff" ? onTurnOnAi : onRetryAi}
                    size="sm"
                    type="button"
                    variant="outline"
                >
                    {ai.reason === "aiOff" ? resolve.turnOnAiAction : retry}
                </Button>
            ) : null}
        </div>
    );
}

export function ResolveStep({
    ai,
    draft,
    model,
    onBack,
    onCancel,
    onRetryAi,
    onTurnOnAi,
    store,
}: {
    ai: AiStatus;
    draft: Draft;
    model: FileModel;
    onBack: () => void;
    onCancel: () => void;
    onRetryAi: () => void;
    onTurnOnAi: () => void;
    store: DraftStore;
}) {
    const copy = useIntlayer("dashboard-import");
    const { columns, flow, resolve } = copy;
    const stepLabels = useFileStepLabels();
    const [filter, setFilter] = useState<Filter>("all");
    const { more, reset, shown } = useShowMore(PAGE);
    const count = (which: Exclude<Filter, "all">) => model.groups.filter((group) => filterOf(group) === which).length;
    const picks = count("pick");
    const fromAi = count("ai");
    const matched = model.groups.filter((group) => group.found !== "none").length;
    const visible = filter === "all" ? model.groups : model.groups.filter((group) => filterOf(group) === filter);
    const unread = draft.unreadPages.length > 0 ? pageRanges(draft.unreadPages) : null;
    const pdf = draft.source === "pdf";
    const order = fileSteps(pdf ? "pdf" : "csv", draft.source);
    const rails = railSteps(order, "resolve", stepLabels);
    const tabs: { count: number; label: ReactNode; value: Filter }[] = [
        { count: model.groups.length, label: resolve.all, value: "all" },
        { count: count("matched"), label: resolve.matched, value: "matched" },
        ...(fromAi > 0 ? [{ count: fromAi, label: resolve.fromAi, value: "ai" as const }] : []),
        { count: picks, label: resolve.pickCategory, value: "pick" },
    ];
    const review = () => {
        store.change(picks > 0 ? { leftForLater: true, step: "review" } : { step: "review" });
    };
    const mobileFound = (found: GroupView["found"]) => {
        if (found === "none") {
            return resolve.found.none;
        }
        if (found === "ai") {
            return resolve.found.ai;
        }
        return resolve.matched;
    };
    let pages = "";
    if (unread !== null) {
        pages =
            unread.hidden > 0
                ? resolve.unreadPagesMore({ count: unread.hidden, pages: unread.shown }).value
                : unread.shown;
    }

    return (
        <FileShell
            details={<Preparing ai={ai} draft={draft} model={model} />}
            file={{
                mark: <Glyph className="text-app-ink" icon={SOURCE_ICON[draft.source]} size={26} />,
                meta: <DraftMeta draft={draft} />,
                name: draftName(draft),
            }}
            onBack={onBack}
            onCancel={onCancel}
            phoneTitle={stepLabels.resolve}
            step="resolve"
            steps={rails}
            summary={{
                meta: flow.stepCount({ n: order.indexOf("resolve") + 1, total: order.length }),
                name: draftName(draft),
            }}
        >
            <StepTitle>{stepLabels.resolve}</StepTitle>
            {unread === null ? null : (
                <p className="text-app-body text-app-ink mb-4 leading-5 wrap-anywhere">
                    {resolve.unreadPagesNotice({ pages, rows: String(model.rows.length) })}
                </p>
            )}
            <StatusRow ai={ai} onRetryAi={onRetryAi} onTurnOnAi={onTurnOnAi} />
            <AccountsFound draft={draft} model={model} store={store} />
            <Tabs
                className="min-w-0 gap-0"
                onValueChange={(value) => {
                    setFilter(tabs.find((tab) => tab.value === value)?.value ?? "all");
                    reset();
                }}
                value={filter}
            >
                <TabsList
                    aria-label={resolve.all.value}
                    className="bg-app-fill rounded-app-sm h-10 w-full p-[3px] max-sm:h-auto! max-sm:min-h-11"
                    variant="default"
                >
                    {tabs.map((tab) => (
                        <TabsTrigger className={SEGMENT_TRIGGER} key={tab.value} value={tab.value}>
                            {tab.label}
                            <span className="dash-figure text-app-caption font-normal">{tab.count}</span>
                        </TabsTrigger>
                    ))}
                </TabsList>
            </Tabs>
            <div className="mt-2 min-w-0">
                <div className="hidden @min-[44rem]:block">
                    <Table>
                        <TableHeader>
                            <TableRow className="hover:bg-transparent">
                                <TableHead className={TH}>{columns.inYourFile}</TableHead>
                                <TableHead className={cn(TH, "w-16")}>{columns.rows}</TableHead>
                                <TableHead className={TH}>{columns.category}</TableHead>
                                <TableHead className={TH}>{columns.foundBy}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {visible.slice(0, shown).map((group) => (
                                <TableRow className="border-app-rule hover:bg-app-hover" key={group.key}>
                                    <TableCell className={cn(TD, "text-app-body text-app-ink wrap-anywhere")}>
                                        {group.label}
                                    </TableCell>
                                    <TableCell className={cn(TD, "dash-figure text-app-label text-start")}>
                                        {group.rows}
                                    </TableCell>
                                    <TableCell className={cn(TD, "min-w-44")}>
                                        <ReviewCategoryPick
                                            editKey={group.key}
                                            title={group.label}
                                            choice={group.choice}
                                            income={group.income}
                                            newName={group.fromCategory ? group.name : null}
                                            onPick={(choice) =>
                                                store.change({
                                                    categories: { ...draft.categories, [group.key]: choice },
                                                })
                                            }
                                        />
                                    </TableCell>
                                    <TableCell
                                        className={cn(TD, "text-muted-foreground text-app-label whitespace-nowrap")}
                                    >
                                        {resolve.found[group.found]}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
                <ul className="@min-[44rem]:hidden">
                    {visible.slice(0, shown).map((group) => (
                        <li className="border-app-rule flex min-w-0 items-center gap-3 border-b py-3" key={group.key}>
                            <div className="min-w-0 flex-1">
                                <b className="text-app-body text-app-ink block leading-5 font-medium wrap-anywhere">
                                    {group.label}
                                </b>
                                <small className="text-muted-foreground text-app-caption mt-0.5 block leading-4">
                                    {mobileFound(group.found)}
                                </small>
                            </div>
                            <span className="w-40 min-w-0 flex-none">
                                <ReviewCategoryPick
                                    editKey={group.key}
                                    title={group.label}
                                    choice={group.choice}
                                    income={group.income}
                                    newName={group.fromCategory ? group.name : null}
                                    onPick={(choice) =>
                                        store.change({ categories: { ...draft.categories, [group.key]: choice } })
                                    }
                                />
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
            <StepFooter
                actions={
                    <>
                        <Button
                            className="text-muted-foreground hover:text-app-ink max-sm:min-h-11"
                            onClick={onBack}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            {copy.back}
                        </Button>
                        <Button onClick={review} type="button" variant="default">
                            {copy.continue}
                        </Button>
                    </>
                }
                meta={
                    <>
                        {picks > 0
                            ? resolve.canBeLeft({ count: String(picks) })
                            : resolve.matchedSummary({ matched: String(matched), total: String(model.groups.length) })}
                        {shown < visible.length ? (
                            <span className="ms-3 inline-flex">
                                <Button
                                    className="text-muted-foreground hover:text-app-ink -ms-2 h-auto! p-0! max-sm:min-h-11"
                                    onClick={more}
                                    size="sm"
                                    type="button"
                                    variant="ghost"
                                >
                                    {resolve.showMore}
                                </Button>
                            </span>
                        ) : null}
                    </>
                }
            />
        </FileShell>
    );
}
