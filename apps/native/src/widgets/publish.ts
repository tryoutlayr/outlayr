import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { Platform } from "react-native";

import { ledgerZoneOf } from "@/data/ledger-zone";
import { appliedWriteIds } from "@/data/pending-writes-core";
import { buildWalletPush } from "@/data/wallet-push";
import type { Database } from "@/db/client";
import { registerChargeActions } from "@/lib/charge-actions";
import { warnAndContinue } from "@/lib/warn-and-continue";
import { publishIntentSnapshot, publishWalletPush } from "@/lib/widget-bridge";

import BudgetWidget from "./budget";
import InsightsWidget from "./insights";
import LedgerWidget from "./ledger";
import LogWidget from "./log";
import { buildWidgetProps } from "./props";
import { APPLIED_WINDOW_MS, publishWatch } from "./publish-watch";
import ReviewWidget from "./review";
import { buildReviewProps, publishReview } from "./review-props";

/** Reloads are rationed, so this runs on events, never a timer. Failures are swallowed: a stale tile beats a crash. */
export const publishWidgets = Effect.fn("Widgets.publish")(function* publishWidgets(db: Database) {
    if (Platform.OS !== "ios") {
        return;
    }
    yield* Effect.gen(function* publish() {
        const now = yield* DateTime.nowAsDate;
        const appliedSince = now.getTime() - APPLIED_WINDOW_MS;
        const applied = yield* appliedWriteIds(db, appliedSince);
        const zone = yield* ledgerZoneOf(db);
        const props = yield* buildWidgetProps(db, now, zone);

        // Past-dated entries are dropped; the earliest end wins, or a tile on another view stays stale a whole period.
        yield* Effect.sync(() => {
            const rollover = Object.values(props.Budget.views)
                .filter((view) => view.present && view.endsAt > now.getTime())
                .reduce((soonest, view) => Math.min(soonest, view.endsAt), Number.POSITIVE_INFINITY);
            BudgetWidget.updateTimeline([
                { date: now, props: props.Budget },
                ...(Number.isFinite(rollover)
                    ? [{ date: DateTime.toDate(DateTime.makeUnsafe(rollover)), props: props.Budget }]
                    : []),
            ]);
            LedgerWidget.updateSnapshot(props.Ledger);
            InsightsWidget.updateSnapshot(props.Insights);
            LogWidget.updateSnapshot(props.Log);

            // Siri has no configuration, so it gets the unconfigured view.
            const budget = props.Budget.views.auto;
            const insights = props.Insights.windows[props.Insights.defaultPeriod];
            publishIntentSnapshot({
                budget: {
                    limit: budget.limit,
                    name: budget.name,
                    percent: budget.percent,
                    periodLabel: budget.periodLabel,
                    present: budget.present,
                    remaining: budget.remaining,
                    remainingCaption: budget.remainingCaption,
                    spent: budget.spent,
                },
                budgets: props.intentBudgets,
                insights: {
                    income: insights.income,
                    net: insights.net,
                    netPositive: insights.netPositive,
                    periodLabel: insights.periodLabel,
                    rangeLabel: insights.rangeLabel,
                    spent: insights.spent,
                },
            });
            publishWatch(props, now, zone, { ids: applied, since: appliedSince });
        });
    }).pipe(warnAndContinue("[outlayr] widget publish failed"));
    yield* Effect.gen(function* review() {
        const now = yield* DateTime.nowAsDate;
        const zone = yield* ledgerZoneOf(db);
        yield* publishReview(db, ReviewWidget, buildReviewProps(db, now, zone), now);
    }).pipe(warnAndContinue("[outlayr] review widget publish failed"));
    yield* buildWalletPush(db).pipe(
        Effect.flatMap((push) =>
            Effect.sync(() => {
                publishWalletPush(push);
            })
        ),
        warnAndContinue("[outlayr] wallet push build failed")
    );
    yield* registerChargeActions.pipe(warnAndContinue("[outlayr] charge actions failed to register"));
});
