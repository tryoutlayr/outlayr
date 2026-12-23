import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { buildRateTable } from "@outlayr/money/valuation";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { useLocalSearchParams } from "expo-router";

import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { Meta } from "@/data/app-meta-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { setRunwayAccount, setRunwayGoals } from "@/data/runway";
import type { Database } from "@/db/client";
import { projectRunway } from "@/domain/runway";
import type { RunwayTransactionInput } from "@/domain/runway";
import { useOnMount } from "@/lib/lifecycle";
import { RunwayView } from "@/screens/runway";
import { createCommand } from "@/state/atom-command";
import { useAtomAction } from "@/state/use-atom-action";

type State = "month" | "short" | "due" | "setup";

const resetPayVaries = createCommand({
    execute: ({ db }: { db: Database }) => Meta.set(db, "payVaries", false),
    label: "runway:fixtureVaries",
});

/** Runway on a fixed September ledger, so its feature map entries read the same on any day. */
export default function RunwayFixture() {
    const { state = "month" } = useLocalSearchParams<{ state?: State }>();
    const db = useDatabase();
    const zone = useLedgerZone(db);
    const goalsOn = useMeta(db, "runwayGoals");
    const overrides = useMeta(db, "runwayAccounts");
    const setGoals = useAtomAction(setRunwayGoals);
    const setAccount = useAtomAction(setRunwayAccount);
    const setVaries = useAtomAction(resetPayVaries);
    // A replay that stopped halfway leaves its switches on, and every figure after it off.
    useOnMount(() => {
        setGoals({ db, enabled: false });
        setAccount({ accountId: "emergency", db, included: false });
        setVaries({ db });
        return undefined;
    });
    const calendar = zonedCalendar(zone);
    const now = new Date(calendar.at(2026, 8, 8).getTime() + 12 * 3_600_000);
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
                      billed: false,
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
        transactions: setup ? [] : [...bills, ...(state === "due" ? [] : paydays)],
        transfers: [],
        zone,
    });
    return <RunwayView nowMs={now.getTime()} runway={runway} />;
}
