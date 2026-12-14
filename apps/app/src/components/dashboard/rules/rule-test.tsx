import { Button } from "panelui-web/button";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { MerchantTile } from "@/components/ledger/tiles";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";
import type { Rule, Run } from "@/lib/rules";
import { useShowMore } from "@/lib/show-more";

import { Empty } from "../home/empty";
import type { RulesData } from "./data";
import { CategoryBadge, LIT, TagMarks, useShortDay } from "./parts";

// A broad rule can match every entry in the ledger.
const PAGE = 15;
const ROW =
    "border-border grid grid-cols-2 gap-x-3 gap-y-2 border-t px-6 py-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-center sm:gap-x-4";
const HEAD_ROW =
    "text-muted-foreground text-app-caption hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-4 px-6 pt-3 pb-1 sm:grid";

function Stat({ label, tone = "", value }: { label: React.ReactNode; tone?: string; value: React.ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-0.5 px-4 py-3 first:ps-6 last:max-sm:col-span-2 last:max-sm:border-t last:max-sm:ps-6">
            <span className="text-muted-foreground text-app-caption">{label}</span>
            <b className={`dash-figure text-app-title font-medium ${tone}`}>{value}</b>
        </div>
    );
}

export function RuleTest({ data, onBack, rule, run }: { data: RulesData; onBack: () => void; rule: Rule; run: Run }) {
    const { columns, test } = useIntlayer("dashboard-rules");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const shortDay = useShortDay();
    const { more, rowProps, shown } = useShowMore(PAGE);
    if (run.matched.length === 0) {
        const [only] = rule.conditions;
        const named = rule.conditions.length === 1 && only && only.field !== "amount" && only.value !== "";
        const count = String(data.entries.length);
        return (
            <Empty
                action={
                    <Button onClick={onBack} size="sm" variant="outline">
                        {test.back}
                    </Button>
                }
                body={
                    named
                        ? test.emptyHas({
                              count,
                              field: only.field === "merchant" ? test.fieldMerchant.value : test.fieldDescription.value,
                              value: only.value,
                          })
                        : test.emptyLine({ count })
                }
                columns={[{ bar: "w-40", lead: true }, { align: "end", bar: "w-20" }, { bar: "w-24" }, { bar: "w-24" }]}
                head={[columns.entry, columns.amount, columns.now, columns.becomes]}
                kind="list"
                title={test.emptyTitle}
            />
        );
    }
    const changes = new Map(run.changes.map((change) => [change.entry.id, change]));
    // The cap would hide the entries this test exists to show, so they come first.
    const rows = run.matched.toSorted(
        (a, b) => Number(changes.has(b.id)) - Number(changes.has(a.id)) || b.day.localeCompare(a.day)
    );
    const total = run.matched.reduce((sum, entry) => sum + Math.abs(entry.worth), 0);
    return (
        <>
            <div className="border-border grid grid-cols-2 border-b sm:grid-cols-[1fr_1fr_auto]">
                <Stat label={test.match} value={run.matched.length} />
                <Stat
                    label={test.wouldChange}
                    tone={run.changes.length > 0 ? "text-app-warn" : ""}
                    value={run.changes.length}
                />
                <Stat label={test.total} value={money(total, ledger.currency)} />
            </div>
            <div className={HEAD_ROW} role="presentation">
                <span>{columns.entry}</span>
                <span>{columns.now}</span>
                <span>{columns.becomes}</span>
            </div>
            {rows.slice(0, shown).map((entry, index) => {
                const change = changes.get(entry.id);
                return (
                    <div className={`${ROW} ${change ? LIT : ""}`} key={entry.id} {...rowProps(index)}>
                        <div className="col-span-2 flex min-w-0 items-start gap-2.5 sm:col-span-1">
                            <MerchantTile imageUrl={photoSrc(entry.imageKey)} name={entry.note} />
                            <span className="min-w-0">
                                <span className="text-app-body block font-medium wrap-anywhere">{entry.note}</span>
                                <span className="text-muted-foreground text-app-caption mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
                                    <span className="dash-figure whitespace-nowrap">{shortDay(entry.day)}</span>
                                    <span aria-hidden>·</span>
                                    <span
                                        className={`dash-figure whitespace-nowrap ${entry.income ? "text-app-income" : "text-app-spend"}`}
                                    >
                                        {money(entry.income ? entry.amount : -entry.amount, entry.currency)}
                                    </span>
                                </span>
                            </span>
                        </div>
                        <div className="min-w-0">
                            <span className="text-muted-foreground text-app-caption block sm:hidden">
                                {columns.now}
                            </span>
                            <CategoryBadge id={entry.categoryId} />
                        </div>
                        <div className="min-w-0">
                            <span className="text-muted-foreground text-app-caption block sm:hidden">
                                {columns.becomes}
                            </span>
                            {change ? (
                                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                                    {change.categoryId === null ? null : <CategoryBadge id={change.categoryId} />}
                                    <TagMarks ids={change.tagIds} names={data.tagNames} />
                                </span>
                            ) : (
                                <span className="text-muted-foreground text-app-label">{test.noChange}</span>
                            )}
                        </div>
                    </div>
                );
            })}
            {shown < run.matched.length ? (
                <div className="border-border border-t px-6 py-2">
                    <Button onClick={more} size="sm" variant="outline">
                        {test.showMore}
                    </Button>
                </div>
            ) : null}
        </>
    );
}
