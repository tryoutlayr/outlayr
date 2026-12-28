import { toAccountKind } from "@outlayr/money/account-kind";
import { isPickableCurrency } from "@outlayr/money/currency";
import { useLocalSearchParams } from "expo-router";

import { CloseToolbar } from "@/components/close-toolbar";
import { ScreenHeader } from "@/components/screen-header";
import TransferEditor from "@/components/transfer-editor";
import { useDatabase } from "@/contexts/local-data-context";
import { useBankAccounts } from "@/data/accounts";
import { AMOUNT_CEILING } from "@/domain/numpad";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { useTranslation } from "@/i18n/context";
import { oriSeed } from "@/state/entry-params";

export default function TransferCreateScreen() {
    const { leave, setDirty } = useDiscardGuard();
    const t = useTranslation();
    const db = useDatabase();
    const bankAccounts = useBankAccounts(db);
    const params = useLocalSearchParams<{
        amount?: string;
        currency?: string;
        /** Epoch milliseconds. */
        date?: string;
        /** "1" when opened from the exchange entry points. */
        exchange?: string;
        fromAccountId?: string;
        /** "1" when the voice draft named a source the ledger could not place. */
        fromUnresolved?: string;
        note?: string;
        oriChange?: string;
        oriThread?: string;
        toAccountId?: string;
        toUnresolved?: string;
    }>();
    const exchange = params.exchange === "1";
    const assets = bankAccounts.filter((account) => toAccountKind(account.kind) !== "liability");
    const asset = (id: string | undefined) => assets.find((account) => account.id === id);
    const fromAccount = asset(params.fromAccountId);
    // Without a source, sell what the amount is in when an account holds it, else dollars. Bolívares only arrive.
    const fromCurrency =
        fromAccount?.currency ??
        (params.currency !== "VES" && assets.some((account) => account.currency === params.currency)
            ? params.currency
            : undefined) ??
        "USD";
    const exchangeFrom = fromAccount ?? assets.find((account) => account.currency === fromCurrency);
    const exchangeTo =
        asset(params.toAccountId) ??
        assets.find((account) => account.currency === (fromCurrency === "VES" ? "USD" : "VES")) ??
        assets.find((account) => account.currency !== fromCurrency);
    const fromAccountId = exchange ? exchangeFrom?.id : params.fromAccountId;
    const toAccountId = exchange ? exchangeTo?.id : params.toAccountId;
    const amount = Number(params.amount);
    const date = new Date(Number(params.date));
    const currencyKnown = params.currency === undefined || isPickableCurrency(params.currency);
    const seed = {
        amount: currencyKnown && amount > 0 && amount < AMOUNT_CEILING ? amount : undefined,
        currency: currencyKnown ? params.currency : undefined,
        date: date.getTime() > 0 ? date : undefined,
        fromAccountId,
        fromUnresolved: params.fromUnresolved === "1" || (exchange && fromAccountId === undefined),
        note: params.note,
        ori: oriSeed(params),
        toAccountId,
        toUnresolved: params.toUnresolved === "1" || (exchange && toAccountId === undefined),
    };

    return (
        <>
            <ScreenHeader title={t(exchange ? "transfers.exchange.title" : "transfers.title")} />
            <CloseToolbar placement="left" />

            <TransferEditor onDirtyChange={setDirty} onDone={leave} seed={seed} />
        </>
    );
}
