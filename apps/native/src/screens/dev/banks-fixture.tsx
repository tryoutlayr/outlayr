import { ConvexProvider, ConvexReactClient } from "convex/react";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { useNow } from "@/data/use-now";
import type { BankInstitution } from "@/domain/linked-banks";
import { useTranslation } from "@/i18n/context";
import { BankEntry, BankGateView, BanksList } from "@/screens/settings/banks";
import { KeptBanks, useKeptDeletion } from "@/screens/settings/kept-banks";
import { createCommand } from "@/state/atom-command";
import type { deleteKeptBankCommand, KeptBankDelete } from "@/state/banking-commands";

import { bankAccounts, INSTITUTIONS, isBankState, isKeptState, keptAccounts } from "./bank-fixtures";
import type { KeptState } from "./bank-fixtures";

const isOutcome = Schema.is(Schema.Literals(["deleted", "linkedAgain", "refused"]));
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

function Entry({ kept, linking }: { kept?: ReactNode; linking: boolean }) {
    const [client] = useState(
        () => new FixtureBanks("https://fixture.invalid", { skipConvexDeploymentUrlCheck: true })
    );
    const [busy, setBusy] = useState(false);
    const link = (_institution: BankInstitution) => setBusy(linking);
    return (
        <ConvexProvider client={client}>
            <BankEntry bankLink={{ busy, failed: false, link }} kept={kept} repair={null} repairProvider={null} />
        </ConvexProvider>
    );
}

const DELETE_MS = 1500;

/** The pages with accounts kept from a plan that ended. A delete takes a moment, then ends in `outcome`. */
function Kept({ now, outcome, state }: { now: number; outcome: KeptBankDelete; state: KeptState }) {
    const t = useTranslation();
    const [accounts, setAccounts] = useState(() => keptAccounts(state));
    const [linked, setLinked] = useState(false);
    const remove: typeof deleteKeptBankCommand = createCommand({
        execute: ({ id }) =>
            Effect.sync(() => {
                if (outcome !== "refused") {
                    setAccounts((kept) => kept.filter((account) => account.id !== id));
                }
                setLinked(outcome === "linkedAgain");
                return outcome;
            }).pipe(Effect.delay(DELETE_MS)),
        label: "fixture:deleteKept",
    });
    const deletion = useKeptDeletion(accounts, remove);
    const ended = state === "lapsed" || state === "lapsed-dates";
    const kept = (
        <KeptBanks
            accounts={accounts}
            deletion={deletion}
            planBack={!ended}
            title={ended ? undefined : t("settings.banks.kept.title")}
        />
    );
    if (linked) {
        return <BanksList accounts={bankAccounts("working", now)} kept={kept} />;
    }
    if (ended) {
        return <BankGateView gate={accounts.length > 0 ? "lapsed" : "free"} kept={kept} />;
    }
    return state === "both" ? (
        <BanksList accounts={bankAccounts("working", now)} kept={kept} />
    ) : (
        <Entry kept={kept} linking={false} />
    );
}

/**
 * `?show=<working|relink|ended|two|free|sync|personal|entry|linking>`; in `linking`, a tapped bank never finishes.
 * After the plan ended, `?show=<lapsed|lapsed-dates|back|both>`, where `&delete=<refused|linkedAgain>` ends a delete.
 */
export default function BanksFixture() {
    const { delete: outcome, show } = useLocalSearchParams<{ delete?: string; show?: string }>();
    const now = useNow();
    if (isKeptState(show)) {
        return <Kept key={show} now={now} outcome={isOutcome(outcome) ? outcome : "deleted"} state={show} />;
    }
    if (isGate(show)) {
        return <BankGateView gate={show} />;
    }
    if (show === "entry" || show === "linking") {
        return <Entry linking={show === "linking"} />;
    }
    return <BanksList accounts={bankAccounts(isBankState(show) ? show : "working", now)} />;
}
