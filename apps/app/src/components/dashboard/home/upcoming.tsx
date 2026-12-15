import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { LookTile, MerchantTile } from "@/components/ledger/tiles";
import { Item, ItemContent, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item";
import { addDays } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { photoSrc } from "@/lib/photo-src";
import { cn } from "@/lib/utils";

import { staggerStyle, useDateFormat } from "./format";

const UPCOMING_ROWS = 4;
const UPCOMING_DAYS = 30;
const LOGO = "inline-flex shrink-0 [&>img]:size-6 [&>span]:size-6";

export function Upcoming() {
    const { filters, ledger, overview } = useDashboard();
    const { panel: copy } = useIntlayer("dashboard-home");
    const date = useDateFormat();
    const { money } = useDisplayFormat();
    const horizon = addDays(ledger.today, UPCOMING_DAYS);
    const charges = overview.upcoming.charges
        .filter(
            (charge) =>
                charge.nextCharge <= horizon &&
                (filters.accounts.length === 0 || filters.accounts.includes(charge.accountId ?? ""))
        )
        .slice(0, UPCOMING_ROWS);
    if (charges.length === 0) {
        return null;
    }
    const values = charges.map((charge) => {
        if (charge.valued !== null) {
            return charge.valued;
        }
        if (charge.currency === overview.upcoming.currency) {
            return charge.amount;
        }
        return null;
    });
    const total = values.some((value) => value === null)
        ? null
        : values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    return (
        <section className="border-app-rule min-w-0 border-t pt-5">
            <div className="flex items-baseline justify-between gap-3">
                <Link
                    className="text-app-compact inline-flex min-w-0 items-center gap-1.5 font-semibold underline-offset-4 hover:underline"
                    to="/recurring"
                    viewTransition={viewTransition("push-left")}
                >
                    <h2>{copy.upcoming}</h2>
                </Link>
                {total === null ? null : (
                    <span className="dash-figure text-app-muted text-app-label">
                        {money(total, overview.upcoming.currency)}
                    </span>
                )}
            </div>
            <ItemGroup className="mt-2 gap-0">
                {charges.map((charge, index) => {
                    const value =
                        charge.valued === null
                            ? { amount: charge.amount, currency: charge.currency }
                            : { amount: charge.valued, currency: overview.upcoming.currency };
                    return (
                        <Item
                            className="app-home-row-in min-h-9 flex-nowrap gap-2.5 px-0 py-1.5"
                            key={charge.id}
                            size="xs"
                            style={staggerStyle(index)}
                        >
                            <ItemMedia className="shrink-0">
                                <span className={LOGO}>
                                    {charge.look.icon || charge.look.emoji ? (
                                        <LookTile look={charge.look} plain size="md" />
                                    ) : (
                                        <MerchantTile
                                            imageUrl={photoSrc(charge.look.imageKey)}
                                            name={charge.note}
                                            size="md"
                                        />
                                    )}
                                </span>
                            </ItemMedia>
                            <ItemContent className="min-w-0 flex-1">
                                <ItemTitle className="text-app-label text-app-ink w-auto min-w-0 font-medium wrap-anywhere">
                                    {charge.note}
                                </ItemTitle>
                            </ItemContent>
                            <span className="dash-figure text-app-muted text-app-caption shrink-0">
                                {date.day(charge.nextCharge)}
                            </span>
                            <span
                                className={cn(
                                    "dash-figure text-app-label shrink-0 text-end font-medium",
                                    charge.kind === "income" ? "text-app-income" : "text-app-ink"
                                )}
                            >
                                {money(value.amount, value.currency)}
                            </span>
                        </Item>
                    );
                })}
            </ItemGroup>
        </section>
    );
}
