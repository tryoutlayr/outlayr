import { ConvexProvider, ConvexReactClient } from "convex/react";
import * as Schema from "effect/Schema";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { useNow } from "@/data/use-now";
import type { BankInstitution } from "@/domain/linked-banks";
import { BankEntry, BankGateView, BanksList } from "@/screens/settings/banks";

import { bankAccounts, INSTITUTIONS, isBankState } from "./bank-fixtures";

const isGate = Schema.is(Schema.Literals(["free", "personal", "sync"]));

/** Answers every query with the fixture's banks and never connects. */
class FixtureBanks extends ConvexReactClient {
    override watchQuery() {
        return {
            journal: () => undefined,
            // SAFETY: the bank search is the only query under this client.
            localQueryResult: () => INSTITUTIONS as never,
            onUpdate: () => () => undefined,
        };
    }
}

function Entry({ linking }: { linking: boolean }) {
    const [client] = useState(
        () => new FixtureBanks("https://fixture.invalid", { skipConvexDeploymentUrlCheck: true })
    );
    const [busy, setBusy] = useState(false);
    const link = (_institution: BankInstitution) => setBusy(linking);
    return (
        <ConvexProvider client={client}>
            <BankEntry bankLink={{ busy, failed: false, link }} repair={null} repairProvider={null} />
        </ConvexProvider>
    );
}

/**
 * The banks page in any state, with no bank and no account behind it:
 * `?show=<working|relink|ended|two|free|sync|personal|entry|linking>`. In `linking`, a tapped bank never finishes.
 */
export default function BanksFixture() {
    const { show } = useLocalSearchParams<{ show?: string }>();
    const now = useNow();
    if (isGate(show)) {
        return <BankGateView gate={show} />;
    }
    if (show === "entry" || show === "linking") {
        return <Entry linking={show === "linking"} />;
    }
    return <BanksList accounts={bankAccounts(isBankState(show) ? show : "working", now)} />;
}
