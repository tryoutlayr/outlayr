import { descriptorKey } from "@outlayr/money/merchant-key";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { buildRateTable } from "@outlayr/money/valuation";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import * as Effect from "effect/Effect";
import { useLocalSearchParams } from "expo-router";

import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { Meta } from "@/data/app-meta-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { setRunwayAccount, setRunwayGoals } from "@/data/runway";
import type { Database } from "@/db/client";
import { detectPaydays } from "@/domain/payday-detect";
import type { IncomeEntry } from "@/domain/payday-detect";
import { projectRunway } from "@/domain/runway";
import type { RunwayTransactionInput } from "@/domain/runway";
import { useMirror, useOnMount } from "@/lib/lifecycle";
import { RunwayView } from "@/screens/runway";
import { createCommand } from "@/state/atom-command";
import { useAtomAction } from "@/state/use-atom-action";

type State = "month" | "short" | "due" | "setup" | "suggested" | "unwanted";

const SUGGESTED_KEY = `${descriptorKey("Acme Payroll")}|USD`;

const resetPayVaries = createCommand({
    execute: ({ db }: { db: Database }) => Meta.set(db, "payVaries", false),
    label: "runway:fixtureVaries",
});

const clearDismissedPayday = Effect.fn("RunwayFixture.clearDismissedPayday")(function* clearDismissedPayday({
    db,
    key,
}: {
    db: Database;
    key: string;
}) {
    const dismissed = yield* Meta.get(db, "dismissedPaydays");
    if (!dismissed.includes(key)) {
        return;
    }
    yield* Meta.set(
        db,
        "dismissedPaydays",
        dismissed.filter((entry) => entry !== key)
    );
});

const resetDismissedPayday = createCommand({
    execute: clearDismissedPayday,
    label: "runway:fixtureDismissedPayday",
});

/** Runway on a fixed September ledger, so its feature map entries read the same on any day. */
export default function RunwayFixture() {
    const { state = "month" } = useLocalSearchParams<{ state?: State }>();
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const goalsOn = useMeta(db, "runwayGoals");
    const overrides = useMeta(db, "runwayAccounts");
    const dismissed = useMeta(db, "dismissedPaydays");
    const setGoals = useAtomAction(setRunwayGoals);
    const setAccount = useAtomAction(setRunwayAccount);
    const setVaries = useAtomAction(resetPayVaries);
    const setDismissedPayday = useAtomAction(resetDismissedPayday);
    // A replay that stopped halfway leaves its switches on, and every figure after it off.
    useOnMount(() => {
        setGoals({ db, enabled: false });
        setAccount({ accountId: "emergency", db, included: false });
        setVaries({ db });
        return undefined;
    });
    // Opening another state's link reuses this screen, so a dismissal would outlive the replay that made it.
    useMirror([state], () => {
        setDismissedPayday({ db, key: SUGGESTED_KEY });
        return undefined;
    });
    const calendar = zonedCalendar(zone);
    const now = new Date(calendar.at(2026, 8, 8).getTime() + 12 * 3_600_000);
    const suggestedIncome: IncomeEntry[] = [15, 31].map((day) => ({
        accountId: "checking",
        amount: 1200,
        categoryId: null,
        categoryPreset: null,
        currency: "USD",
        date: calendar.at(2026, 7, day),
        feeForId: null,
        note: "Acme Payroll",
        onceRecurring: false,
        recurringType: RECURRING_TYPE.none,
        transferId: null,
    }));
    const detected = detectPaydays(suggestedIncome, now, zone)[0] ?? null;
    const suggesting = state === "suggested" || state === "unwanted";
    const suggestion = suggesting && detected !== null && !dismissed.includes(detected.key) ? detected : null;
    const monthly = (name: string, amount: number, date: number, category: string | null): RunwayTransactionInput => ({
        accountId: "checking",
        amount,
        category,
        currency: "USD",
        date: calendar.at(2026, 8, date),
        id: `${name}-${date}`,
        income: category === null,
        note: name,
        recurringAnchorDay: date,
        recurringCoefficient: 1,
        recurringType: RECURRING_TYPE.monthly,
    });
    const paydays = [monthly("Payday", 1600, 15, null), monthly("Payday", 1600, 30, null)];
    const bills = [
        monthly("Netflix", 18, 10, "Subscriptions"),
        monthly("Rent", 1350, state === "short" ? 14 : 18, "Housing"),
        monthly("Spotify", 12, 21, "Subscriptions"),
    ];
    const setup = state === "setup";
    const due = state === "due" || suggesting;
    const runway = projectRunway({
        accounts: setup
            ? []
            : [
                  { balance: 800, id: "checking", kind: "asset", name: "Checking" },
                  { balance: 80, id: "cash", kind: "asset", name: "Cash" },
                  { balance: 1800, id: "emergency", kind: "asset", name: "Emergency fund" },
                  { balance: 800, id: "japan", kind: "asset", name: "Japan trip" },
              ],
        currency: "USD",
        dues: setup
            ? []
            : [
                  ...[4, 5, 6].map((index) => ({
                      accountId: "visa",
                      amount: 48,
                      count: 12,
                      currency: "USD",
                      dueOn: calendar.at(2026, 4 + index, 12),
                      index,
                      billedIn: null,
                      kind: "cuota" as const,
                      name: "Phone",
                      overdue: false,
                      planId: "phone",
                  })),
                  {
                      accountId: "maya",
                      amount: 90,
                      currency: "USD",
                      dueOn: calendar.at(2026, 8, 14),
                      goalId: "maya",
                      kind: "debt",
                      name: "Maya Chen",
                      person: true,
                  },
              ],
        goals: setup
            ? []
            : [
                  {
                      accountId: "emergency",
                      id: "emergency",
                      name: "Emergency fund",
                      saved: 1800,
                      target: 5000,
                      targetDate: calendar.at(2026, 10, 30),
                  },
                  {
                      accountId: "japan",
                      id: "japan",
                      name: "Japan trip",
                      saved: 800,
                      target: 3000,
                      targetDate: calendar.at(2026, 11, 30),
                  },
              ],
        goalsOn,
        loans: [],
        now,
        overrides,
        rates: buildRateTable([]),
        transactions: setup ? [] : [...bills, ...(due ? [] : paydays)],
        transfers: [],
        zone,
    });
    return <RunwayView nowMs={now.getTime()} runway={runway} suggestion={suggestion} />;
}
