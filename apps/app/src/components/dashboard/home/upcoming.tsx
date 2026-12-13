import ArrowRight02Icon from "@hugeicons/core-free-icons/ArrowRight02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { LookTile, MerchantTile } from "@/components/ledger/tiles";
import { addDays } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { photoSrc } from "@/lib/photo-src";

import { PanelHeading } from "./card-frame";
import { useDateFormat } from "./format";

const UPCOMING_ROWS = 4;
const UPCOMING_DAYS = 30;
const LOGO = "inline-flex shrink-0 [&>img]:size-[23px] [&>span]:size-[23px]";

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
    return (
        <section className="min-w-0 p-5 @max-[40rem]:px-0 @max-[40rem]:pt-0">
            <PanelHeading>
                <Link
                    className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
                    to="/recurring"
                    viewTransition={viewTransition("push-left")}
                >
                    {copy.upcoming}
                    <HugeiconsIcon className="text-app-tint" icon={ArrowRight02Icon} size={15} strokeWidth={2} />
                </Link>
            </PanelHeading>
            <div className="mt-2.25 flex flex-col">
                {charges.map((charge) => {
                    const value =
                        charge.valued === null
                            ? { amount: charge.amount, currency: charge.currency }
                            : { amount: charge.valued, currency: overview.upcoming.currency };
                    return (
                        <div className="flex min-h-10 items-center gap-2.5 py-1" key={charge.id}>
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
                            <div className="flex flex-1 flex-wrap items-baseline gap-x-2.5 gap-y-0.5 wrap-anywhere">
                                <span className="text-app-label font-medium">{charge.note}</span>
                                <span className="dash-figure ms-auto flex flex-wrap items-baseline justify-end gap-x-2.5 text-end">
                                    <span className="text-app-caption text-app-muted">
                                        {date.day(charge.nextCharge)}
                                    </span>
                                    <span
                                        className={`text-app-label font-medium ${
                                            charge.kind === "income" ? "text-app-income" : "text-app-ink"
                                        }`}
                                    >
                                        {money(value.amount, value.currency)}
                                    </span>
                                </span>
                            </div>
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
