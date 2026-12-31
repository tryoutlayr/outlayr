import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import Chart01Icon from "@hugeicons/core-free-icons/Chart01Icon";
import CheckmarkCircle02Icon from "@hugeicons/core-free-icons/CheckmarkCircle02Icon";
import PlayIcon from "@hugeicons/core-free-icons/PlayIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import TransactionHistoryIcon from "@hugeicons/core-free-icons/TransactionHistoryIcon";
import type { IconSvgElement } from "@hugeicons/react";
import { Frame } from "panelui-web/frame";
import { Kpi } from "panelui-web/kpi";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { Button } from "@/components/ui/button";
import { flowMotion } from "@/components/ui/flow-motion";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useNumberLocale } from "@/lib/exchange-locale";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { wholePercentFormat } from "@/lib/percent-format";
import {
    categoryOf,
    dismissed,
    removed,
    reordered,
    resolved,
    ruleFromSuggestion,
    runOf,
    saved,
    tagsOf,
    toggled,
    unresolved,
} from "@/lib/rules";
import type { Conflict, ConflictChoice, Rule, Suggestion } from "@/lib/rules";
import { useUrlText } from "@/lib/url-text";

import { Glyph } from "../accounts/glyph";
import { Empty } from "../home/empty";
import { ConflictList } from "./conflicts";
import type { ConflictChoices } from "./conflicts";
import { useRuleWrites, useRulesData } from "./data";
import type { RuleWrites, RulesData } from "./data";
import { DeleteDialog, DuplicateDialog, RunDialog } from "./dialogs";
import { useCategoryLook, useConditionText } from "./parts";
import { RuleList } from "./rule-list";
import type { Moving, RuleActions } from "./rule-list";
import { RuleSheet } from "./rule-sheet";
import type { SheetTarget } from "./rule-sheet";
import { NEW_RULE, RULE_TABS, tabOf } from "./search";
import type { RuleTab, RulesSearch, SetRulesSearch } from "./search";
import { SuggestedTable } from "./suggested";

const PERCENT = 100;
const TILE = "rounded-app-xl bg-card flex min-w-0 flex-col border px-4 py-3";

function Figure({
    icon,
    label,
    note,
    bar,
    tone = "",
    value,
}: {
    icon: IconSvgElement;
    label: ReactNode;
    note: ReactNode;
    bar?: ReactNode;
    tone?: string;
    value: ReactNode;
}) {
    return (
        <div className={TILE}>
            <Kpi className="h-full min-w-0 justify-center gap-0">
                <Kpi.Header className="gap-2">
                    <Glyph className="text-muted-foreground flex-none" icon={icon} size={16} />
                    <Kpi.Title className="text-app-label">{label}</Kpi.Title>
                </Kpi.Header>
                <Kpi.Value className={`dash-figure text-app-figure mt-1 font-semibold ${tone}`}>{value}</Kpi.Value>
                {bar}
                <Kpi.Footer className="text-app-caption mt-1">{note}</Kpi.Footer>
            </Kpi>
        </div>
    );
}

function Band({ active, conflicts, data }: { active: number; conflicts: number; data: RulesData }) {
    const copy = useIntlayer("dashboard-rules");
    const percent = wholePercentFormat(useNumberLocale());
    const share = data.entries.length === 0 ? 0 : Math.round((data.stats.matched / data.entries.length) * PERCENT);
    return (
        <div className="app-rise-in grid gap-3 max-sm:hidden sm:grid-cols-2 lg:grid-cols-4">
            <Figure icon={CheckmarkCircle02Icon} label={copy.kpi.active} note={copy.firstMatch} value={active} />
            <Figure
                icon={TransactionHistoryIcon}
                label={copy.kpi.matches}
                note={copy.test.entries({ count: data.entries.length })}
                value={data.stats.matched}
            />
            <Figure
                bar={
                    <div aria-hidden className="bg-border rounded-app-xs mt-2 h-1.5 w-full overflow-hidden">
                        <span
                            className="app-bar-grow-in bg-foreground rounded-app-xs block h-full"
                            style={{ width: `${share}%` }}
                        />
                    </div>
                }
                icon={Chart01Icon}
                label={copy.kpi.shareLabel}
                note={copy.kpi.share}
                value={percent(share / PERCENT)}
            />
            <Figure
                icon={AlertCircleIcon}
                label={copy.kpi.conflicts}
                note={conflicts > 0 ? copy.kpi.review : copy.conflicts.emptyTitle}
                tone={conflicts > 0 ? "text-app-warn" : ""}
                value={conflicts}
            />
        </div>
    );
}

function RuleTabs({
    counts,
    setSearch,
    tab,
}: {
    counts: Record<RuleTab, number>;
    setSearch: SetRulesSearch;
    tab: RuleTab;
}) {
    const copy = useIntlayer("dashboard-rules");
    return (
        <Tabs
            className="min-w-0 max-sm:w-full"
            onValueChange={(value) => setSearch({ tab: value === "all" ? null : String(value) })}
            value={tab}
        >
            <TabsList
                aria-label={copy.title.value}
                className="bg-app-rail gap-0.5 group-data-horizontal/tabs:h-auto max-sm:w-full"
            >
                {RULE_TABS.map((each) => (
                    <TabsTrigger
                        className="text-app-label h-7 flex-none px-2.5 max-sm:h-auto max-sm:min-w-0 max-sm:flex-auto max-sm:px-1 max-sm:py-1 max-sm:wrap-anywhere max-sm:whitespace-normal"
                        key={each}
                        value={each}
                    >
                        {copy.tabs[each]}
                        <span className="dash-figure text-app-caption text-app-muted max-sm:sr-only">
                            {counts[each]}
                        </span>
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}

function ConflictNotice({ conflict, onReview }: { conflict: Conflict; onReview: () => void }) {
    const { conflicts } = useIntlayer("dashboard-rules");
    const count = String(conflict.entries.length);
    const names = { first: conflict.first.name, second: conflict.second.name };
    return (
        <div className="text-app-label text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-1">
            <Glyph className="text-app-warn flex-none" icon={AlertCircleIcon} size={16} />
            <span className="min-w-0 wrap-anywhere">
                {conflict.entries.length === 1 ? conflicts.bothOne(names) : conflicts.both({ ...names, count })}
            </span>
            <button
                className="text-app-tint focus-visible:ring-app-tint rounded-app-xs font-medium hover:underline focus-visible:ring-2 focus-visible:ring-offset-2"
                onClick={onReview}
                type="button"
            >
                {conflicts.review}
            </button>
        </div>
    );
}

function Foot({
    data,
    filtered,
    moving,
    shown,
    tab,
}: {
    data: RulesData;
    filtered: boolean;
    moving: Moving | null;
    shown: number;
    tab: RuleTab;
}) {
    const copy = useIntlayer("dashboard-rules");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    if (tab === "suggested") {
        return <span>{copy.suggested.footer}</span>;
    }
    if (tab === "conflicts") {
        const clash = new Map(data.conflicts.flatMap((conflict) => conflict.entries).map((entry) => [entry.id, entry]));
        const clashTotal = [...clash.values()].reduce((sum, entry) => sum + Math.abs(entry.worth), 0);
        return (
            <span>
                {copy.conflicts.total} <span className="dash-figure">{money(clashTotal, ledger.currency)}</span>
            </span>
        );
    }
    let hint = null;
    if (moving) {
        hint = copy.footer.moving({ name: moving.name, position: String(moving.position) });
    } else if (!filtered) {
        hint = copy.footer.drag;
    }
    return (
        <>
            <span>{shown === 1 ? copy.footer.one : copy.footer.count({ count: String(shown) })}</span>
            <span aria-live="polite" className="ms-auto max-sm:sr-only">
                {hint}
            </span>
        </>
    );
}

function RuleEmpty({ action, body, title }: { action: ReactNode; body?: ReactNode; title: ReactNode }) {
    return <Empty action={action} body={body} kind="list" title={title} />;
}

function sheetTargetOf(
    rules: readonly Rule[],
    suggestions: readonly Suggestion[],
    search: RulesSearch
): SheetTarget | null {
    if (search.rule === undefined) {
        return null;
    }
    if (search.rule === NEW_RULE) {
        return {
            key: `${NEW_RULE}:${search.from ?? ""}`,
            rule: null,
            seed: suggestions.find((suggestion) => suggestion.key === search.from) ?? null,
        };
    }
    const rule = rules.find((each) => each.id === search.rule);
    return rule ? { key: rule.id, rule, seed: null } : null;
}

function useRuleFilter(data: RulesData, raw: string | undefined, setSearch: SetRulesSearch) {
    const { locale } = useLocale();
    const look = useCategoryLook();
    const conditionText = useConditionText();
    const [query, setQuery] = useUrlText(raw ?? "", (next) => setSearch({ q: next }, { replace: true }));
    const needle = query.trim().toLocaleLowerCase(locale);
    const filtered = needle !== "";
    const matchesQuery = (rule: Rule) => {
        const category = categoryOf(rule);
        const fields = [
            rule.name,
            ...rule.conditions.map((condition) => {
                const { field, op, value } = conditionText(condition);
                return `${field} ${op} ${value}`;
            }),
            category === null ? undefined : look(category)?.name,
            ...tagsOf(rule).map((id) => data.tagNames.get(id)),
        ];
        return fields.some((text) => text?.toLocaleLowerCase(locale).includes(needle));
    };
    const shown = filtered ? data.book.rules.filter(matchesQuery) : data.book.rules;
    return { filtered, query, setQuery, shown };
}

/** The copy is saved only on confirm, right after its source's current position. */
function useDuplication(rules: readonly Rule[], writes: RuleWrites, setSearch: SetRulesSearch) {
    const [pending, setPending] = useState<string | null>(null);
    const source = pending === null ? undefined : rules.find((each) => each.id === pending);
    if (pending !== null && source === undefined) {
        setPending(null);
    }
    const close = () => setPending(null);
    const confirm = ({ name, on }: Pick<Rule, "name" | "on">) => {
        const id = crypto.randomUUID();
        close();
        const next = writes.update((current) => {
            const at = current.rules.findIndex((each) => each.id === pending);
            const latest = current.rules[at];
            return latest === undefined ? current : saved(current, { ...latest, id, name, on }, at + 1);
        });
        if (next.rules.some((each) => each.id === id)) {
            setSearch({ rule: id, view: null });
        }
    };
    return { close, confirm, open: (rule: Rule) => setPending(rule.id), source };
}

interface ScreenProps {
    data: RulesData;
    search: RulesSearch;
    setSearch: SetRulesSearch;
    writes: RuleWrites;
}

export function RulesScreen({ data, search, setSearch, writes }: ScreenProps) {
    const copy = useIntlayer("dashboard-rules");
    const look = useCategoryLook();
    const [moving, setMoving] = useState<Moving | null>(null);
    const [running, setRunning] = useState<Rule | "all" | null>(null);
    const [deleting, setDeleting] = useState<Rule | null>(null);
    const [choices, setChoices] = useState<ConflictChoices>({});
    const { book, conflicts, stats, suggestions } = data;
    const { rules } = book;
    const tab = tabOf(search);
    const target = sheetTargetOf(rules, suggestions, search);
    const categoryName = (id: string) => look(id)?.name ?? "";
    const closeSheet = () => setSearch({ from: null, rule: null, view: null });
    const create = () => setSearch({ from: null, rule: NEW_RULE, view: null });
    const { filtered, query, setQuery, shown } = useRuleFilter(data, search.q, setSearch);
    const duplication = useDuplication(rules, writes, setSearch);

    const actions: RuleActions = {
        onDelete: setDeleting,
        onDuplicate: duplication.open,
        onEdit: (rule) => setSearch({ rule: rule.id, view: null }),
        onMove: (rule, position) => {
            writes.update((current) => reordered(current, rule.id, position));
        },
        onRun: setRunning,
        onTest: (rule) => setSearch({ rule: rule.id, view: "test" }),
        onToggle: (rule, on) => {
            writes.update((current) => toggled(current, rule.id, on));
            if (!on) {
                const count = stats.byRule.get(rule.id)?.count ?? 0;
                const { name } = rule;
                const one = count === 1 ? copy.toast.offOne({ name }) : copy.toast.off({ count: String(count), name });
                writes.undoable((count === 0 ? copy.toast.offNone({ name }) : one).value, () => {
                    writes.update((current) => toggled(current, rule.id, true));
                });
            }
        },
    };

    const remove = (rule: Rule) => {
        const at = rules.findIndex((each) => each.id === rule.id);
        const kept = book.settled.filter((key) => key.split("|").includes(rule.id));
        writes.update((current) => removed(current, rule.id));
        if (search.rule === rule.id) {
            closeSheet();
        }
        writes.undoable(copy.toast.deleted({ name: rule.name }).value, () => {
            writes.update((current) => ({
                ...saved(current, rule, at),
                settled: [...new Set([...current.settled, ...kept])],
            }));
        });
    };

    const saveChoices = () => {
        const picks = conflicts.map((conflict) => ({ choice: choices[conflict.key] ?? "first", conflict }));
        const live = new Set(data.tagNames.keys());
        const next = writes.update((current) =>
            picks.reduce((made, { choice, conflict }) => resolved(made, conflict, choice), current)
        );
        setChoices({});
        const refiled = new Map(
            picks.flatMap(({ choice, conflict }) =>
                choice === "second" ? conflict.entries.map((entry) => [entry.id, entry] as const) : []
            )
        );
        const active = next.rules.filter((rule) => rule.on);
        const changes = runOf(active, [...refiled.values()], data.kinds, live).changes.flatMap((change) =>
            change.categoryId === null ? [] : [{ ...change, tagIds: [] }]
        );
        if (changes.length > 0) {
            writes.apply(changes, categoryName, () => {
                writes.update((current) => unresolved(current, book, picks));
            });
        }
    };
    const undecided = conflicts.every((conflict) => (choices[conflict.key] ?? "first") === "leave");

    const fresh = rules.length === 0 && tab === "all";
    const noMatch = !fresh && tab === "all" && filtered && shown.length === 0;
    const active = rules.filter((rule) => rule.on).length;
    const first = conflicts[0] ?? null;
    const counts: Record<RuleTab, number> = {
        all: rules.length,
        conflicts: conflicts.length,
        suggested: suggestions.length,
    };

    return (
        <main className="@container flex min-h-dvh min-w-0 flex-col gap-4 px-4 pb-6 sm:px-6">
            <PageBar title={copy.title}>
                {fresh ? null : (
                    <>
                        <Button
                            aria-label={copy.runPast.value}
                            disabled={active === 0}
                            look="panel"
                            onClick={() => setRunning("all")}
                            variant="outline"
                        >
                            <Glyph icon={PlayIcon} size={16} />
                            <span className="max-sm:hidden">{copy.runPast}</span>
                        </Button>
                        {tab === "conflicts" && conflicts.length > 0 ? (
                            <Button disabled={undecided} look="panel" onClick={saveChoices}>
                                {copy.conflicts.save}
                            </Button>
                        ) : (
                            <Button look="panel" onClick={create}>
                                <Glyph icon={Add01Icon} size={16} />
                                {copy.create}
                            </Button>
                        )}
                    </>
                )}
            </PageBar>
            {fresh ? null : <Band active={active} conflicts={conflicts.length} data={data} />}
            <Frame className="min-w-0" variant="plain">
                <Frame.Panel className="rounded-app-xl min-w-0">
                    {fresh ? null : (
                        <div className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-2.5">
                            <RuleTabs counts={counts} setSearch={setSearch} tab={tab} />
                            {tab === "all" ? (
                                <InputGroup className="ms-auto w-full sm:w-64" variant="panel">
                                    <InputGroupAddon>
                                        <Glyph className="text-muted-foreground" icon={Search01Icon} size={16} />
                                    </InputGroupAddon>
                                    <InputGroupInput
                                        aria-label={copy.search.rules.value}
                                        onChange={(event) => setQuery(event.target.value)}
                                        placeholder={copy.search.rules.value}
                                        type="search"
                                        value={query}
                                    />
                                </InputGroup>
                            ) : null}
                        </div>
                    )}
                    <div className="flex min-w-0 flex-col" data-motion="dissolve" key={tab} ref={flowMotion}>
                        {fresh ? (
                            <RuleEmpty
                                action={
                                    <>
                                        {suggestions.length > 0 ? (
                                            <Button
                                                look="panel"
                                                onClick={() => setSearch({ tab: "suggested" })}
                                                variant="outline"
                                            >
                                                {suggestions.length === 1
                                                    ? copy.empty.seeOne
                                                    : copy.empty.see({ count: String(suggestions.length) })}
                                            </Button>
                                        ) : null}
                                        <Button look="panel" onClick={create}>
                                            <Glyph icon={Add01Icon} size={16} />
                                            {copy.create}
                                        </Button>
                                    </>
                                }
                                body={copy.empty.line}
                                title={copy.empty.title}
                            />
                        ) : null}
                        {noMatch ? (
                            <RuleEmpty
                                action={
                                    <Button look="panel" onClick={() => setQuery("")} size="sm" variant="outline">
                                        {copy.empty.clear}
                                    </Button>
                                }
                                title={copy.empty.noMatch}
                            />
                        ) : null}
                        {!fresh && tab === "all" && shown.length > 0 ? (
                            <RuleList
                                actions={actions}
                                data={data}
                                editing={target?.rule?.id ?? null}
                                filtered={filtered}
                                onMoving={setMoving}
                                rules={shown}
                            />
                        ) : null}
                        {tab === "suggested" ? (
                            <SuggestedTable
                                onAdd={(suggestion) => {
                                    writes.update((current) =>
                                        saved(
                                            current,
                                            ruleFromSuggestion(suggestion, crypto.randomUUID()),
                                            current.rules.length
                                        )
                                    );
                                }}
                                onDismiss={(suggestion) => {
                                    writes.update((current) => dismissed(current, suggestion.key));
                                }}
                                suggestions={suggestions}
                            />
                        ) : null}
                        {tab === "conflicts" ? (
                            <ConflictList
                                choices={choices}
                                data={data}
                                onChoose={(key, choice: ConflictChoice) =>
                                    setChoices((current) => ({ ...current, [key]: choice }))
                                }
                            />
                        ) : null}
                        {counts[tab] === 0 || noMatch ? null : (
                            <div
                                className={`text-muted-foreground text-app-label flex min-h-12 flex-wrap items-center gap-2 px-4 py-2 ${tab === "conflicts" ? "bg-app-hover" : ""} border-t`}
                            >
                                <Foot data={data} filtered={filtered} moving={moving} shown={shown.length} tab={tab} />
                            </div>
                        )}
                    </div>
                </Frame.Panel>
            </Frame>
            {first && tab !== "conflicts" ? (
                <ConflictNotice conflict={first} onReview={() => setSearch({ tab: "conflicts" })} />
            ) : null}
            <RuleSheet
                data={data}
                onClose={closeSheet}
                onDelete={setDeleting}
                onRun={setRunning}
                onView={(test) => setSearch({ view: test ? "test" : null }, { replace: true })}
                target={target}
                testing={search.view === "test"}
            />
            {running ? (
                <RunDialog
                    data={data}
                    onClose={() => setRunning(null)}
                    onRun={(changes) => writes.apply(changes, categoryName)}
                    rule={running === "all" ? null : running}
                />
            ) : null}
            {duplication.source ? (
                <DuplicateDialog
                    onClose={duplication.close}
                    onDuplicate={duplication.confirm}
                    rule={duplication.source}
                />
            ) : null}
            {deleting ? (
                <DeleteDialog
                    count={stats.byRule.get(deleting.id)?.count ?? 0}
                    onClose={() => setDeleting(null)}
                    onDelete={() => remove(deleting)}
                    rule={deleting}
                />
            ) : null}
        </main>
    );
}

export function LiveRules({ search, setSearch }: Pick<ScreenProps, "search" | "setSearch">) {
    return <RulesScreen data={useRulesData()} search={search} setSearch={setSearch} writes={useRuleWrites()} />;
}
