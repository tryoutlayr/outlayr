import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { AndroidImportance, setNotificationChannelAsync } from "expo-notifications";

import { ledgerZoneOf } from "@/data/ledger-zone";
import { appliedWriteIds } from "@/data/pending-writes-core";
import { buildWalletPush } from "@/data/wallet-push";
import { translateNow } from "@/i18n/runtime";
import { registerChargeActions } from "@/lib/charge-actions";
import { purchaseListener } from "@/lib/purchase-listener";
import { warnAndContinue } from "@/lib/warn-and-continue";
import type { publishWidgets as iosPublishWidgets } from "@/widgets/publish";

import EntriesWidget from "./glance/entries";
import InboxWidget from "./glance/inbox";
import OverviewWidget from "./glance/overview";
import { buildAndroidWidgetProps, buildInboxProps } from "./glance/props";
import QuickAddWidget from "./glance/quickadd";
import TodayWidget from "./glance/today";
import TrendsWidget from "./glance/trends";
import WalletWidget from "./glance/wallet";
import { buildWidgetProps } from "./props";
import { APPLIED_WINDOW_MS, publishWatch } from "./publish-watch";
import { publishReview } from "./review-props";

const PUSH_CHANNEL = "purchases";

// The native side parses this blob, so its fields are its contract, not this module's.
const encodePush = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

export const publishWidgets: typeof iosPublishWidgets = Effect.fn("Widgets.publish")(function* publishWidgets(db) {
    yield* Effect.gen(function* publish() {
        const zone = yield* ledgerZoneOf(db);
        const props = yield* buildAndroidWidgetProps(db, yield* DateTime.nowAsDate, zone);
        yield* Effect.sync(() => {
            WalletWidget.updateSnapshot(props.Wallet);
            TodayWidget.updateSnapshot(props.Today);
            OverviewWidget.updateSnapshot(props.Overview);
            EntriesWidget.updateSnapshot(props.Entries);
            TrendsWidget.updateSnapshot(props.Trends);
            QuickAddWidget.updateSnapshot(props.QuickAdd);
        });
    }).pipe(warnAndContinue("[outlayr] widget publish failed"));

    yield* Effect.gen(function* review() {
        const now = yield* DateTime.nowAsDate;
        const zone = yield* ledgerZoneOf(db);
        yield* publishReview(db, InboxWidget, buildInboxProps(db, now, zone), now);
    }).pipe(warnAndContinue("[outlayr] review widget publish failed"));

    yield* Effect.gen(function* watch() {
        const now = yield* DateTime.nowAsDate;
        const since = now.getTime() - APPLIED_WINDOW_MS;
        const ids = yield* appliedWriteIds(db, since);
        const zone = yield* ledgerZoneOf(db);
        const props = yield* buildWidgetProps(db, now, zone);
        publishWatch(props, now, zone, { ids, since });
    }).pipe(warnAndContinue("[outlayr] watch publish failed"));

    if (!purchaseListener) {
        return;
    }
    const listener = purchaseListener;
    yield* Effect.gen(function* publish() {
        const push = yield* buildWalletPush(db);
        listener.setSnapshot(encodePush(push));
        yield* Effect.tryPromise(() =>
            setNotificationChannelAsync(PUSH_CHANNEL, {
                importance: AndroidImportance.DEFAULT,
                name: translateNow("settings.wallet.pushChannel"),
            })
        );
        yield* registerChargeActions;
    }).pipe(warnAndContinue("[outlayr] wallet push build failed"));
});
