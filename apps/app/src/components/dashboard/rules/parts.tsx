import { wallNoon } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { Fragment } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { NEUTRAL_COLOR } from "@/lib/dashboard-series-ledger";
import type { Condition } from "@/lib/rules";

import { useCategoryName } from "../home/format";

export const CELL = "h-14 px-3 py-1 align-middle whitespace-normal first:ps-4 last:pe-2 sm:h-16";
export const HEAD = "text-app-caption! h-9 px-3 font-medium first:ps-4 last:pe-2";
export const NAME = "text-app-body font-medium";
export const FIGURE = "dash-figure whitespace-nowrap";
export const LIT = "bg-primary/10 hover:bg-primary/10";
export const NOTE = "text-muted-foreground text-app-label";

export function useShortDay() {
    const { locale } = useLocale();
    const { date } = LANGUAGES[locale];
    const format = new Intl.DateTimeFormat(date === "en-GB" ? "en-US" : date, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
    });
    return (day: string) => format.format(wallNoon(day));
}

export function useCategoryLook() {
    const { ledger } = useDashboard();
    const categoryName = useCategoryName();
    return (id: string) => {
        const category = ledger.categories.get(id);
        if (category) {
            return { color: category.color, name: categoryName(category) };
        }
        const { categories } = ledger.books;
        const row = categories.find((candidate) => candidate.localId === id && candidate.deletedAt === null);
        if (!row) {
            return null;
        }
        const parent = categories.find((candidate) => candidate.localId === row.parentId);
        return {
            color: row.color ?? parent?.color ?? NEUTRAL_COLOR,
            name: categoryName({ id: row.localId, name: row.name ?? "" }),
        };
    };
}

export function CategoryBadge({ id }: { id: string | null }) {
    const look = useCategoryLook();
    const { test } = useIntlayer("dashboard-rules");
    const found = id === null ? null : look(id);
    if (!found) {
        return <span className="text-muted-foreground text-app-label">{test.noCategory}</span>;
    }
    return (
        <span className="text-app-label inline-flex max-w-full min-w-0 items-start gap-1.5">
            <i
                aria-hidden
                className="mt-1.5 size-1.5 flex-none rounded-full"
                style={{ backgroundColor: found.color }}
            />
            <span className="min-w-0 wrap-anywhere">{found.name}</span>
        </span>
    );
}

export function TagMarks({ ids, names }: { ids: readonly string[]; names: ReadonlyMap<string, string> }) {
    return (
        <>
            {ids.flatMap((id) => {
                const name = names.get(id);
                return name === undefined
                    ? []
                    : [
                          <span className="text-muted-foreground text-app-caption wrap-anywhere" key={id}>
                              #{name}
                          </span>,
                      ];
            })}
        </>
    );
}

const CENTS = 2;

export function useConditionText() {
    const { fields, ops } = useIntlayer("dashboard-rules");
    const { locale } = useLocale();
    return (condition: Condition) => ({
        field: fields[condition.field].value,
        op: ops[condition.op].value,
        value:
            condition.field === "amount"
                ? condition.value.toLocaleString(locale, {
                      maximumFractionDigits: CENTS,
                      minimumFractionDigits: CENTS,
                  })
                : condition.value,
    });
}

export function ConditionChip({ condition }: { condition: Condition }) {
    const text = useConditionText()(condition);
    return (
        <span className="text-app-label min-w-0 wrap-anywhere">
            <span className="text-muted-foreground">
                {text.field} {text.op}
            </span>{" "}
            <span className={condition.field === "amount" ? "dash-figure" : undefined}>{text.value}</span>
        </span>
    );
}

export function ConditionList({ conditions }: { conditions: readonly Condition[] }) {
    return (
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            {conditions.map((condition, index) => (
                <Fragment key={`${condition.field}:${condition.op}:${String(condition.value)}`}>
                    {index === 0 ? null : (
                        <span aria-hidden className="text-app-ghost">
                            ·
                        </span>
                    )}
                    <ConditionChip condition={condition} />
                </Fragment>
            ))}
        </span>
    );
}
