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
        toAccountId?: string;
        toUnresolved?: string;
    }>();
    const exchange = params.exchange === "1";
    const assetAccounts = bankAccounts.filter((account) => toAccountKind(account.kind) !== "liability");
    const fromAccountId =
        exchange && params.fromAccountId === undefined
            ? assetAccounts.find((account) => account.currency === "USD")?.id
            : params.fromAccountId;
    const fromAccount =
        fromAccountId === undefined ? undefined : bankAccounts.find((account) => account.id === fromAccountId);
    const differentCurrency =
        fromAccount === undefined ? [] : assetAccounts.filter((account) => account.currency !== fromAccount.currency);
    const toAccountId =
        exchange && params.toAccountId === undefined && fromAccount !== undefined
            ? (differentCurrency.find((account) => account.currency === "VES") ?? differentCurrency[0])?.id
            : params.toAccountId;
    const missingFrom = exchange && params.fromAccountId === undefined && fromAccountId === undefined;
    const missingTo = exchange && params.toAccountId === undefined && toAccountId === undefined;
    const amount = Number(params.amount);
    const date = new Date(Number(params.date));
    const currencyKnown = params.currency === undefined || isPickableCurrency(params.currency);
    const seed = {
        amount: currencyKnown && amount > 0 && amount < AMOUNT_CEILING ? amount : undefined,
        currency: currencyKnown ? params.currency : undefined,
        date: date.getTime() > 0 ? date : undefined,
        fromAccountId,
        fromUnresolved: params.fromUnresolved === "1" || missingFrom,
        note: params.note,
        toAccountId,
        toUnresolved: params.toUnresolved === "1" || missingTo,
    };

    return (
        <>
            <ScreenHeader title={t(exchange ? "transfers.exchange.title" : "transfers.title")} />
            <CloseToolbar placement="left" />

            <TransferEditor onDirtyChange={setDirty} onDone={leave} seed={seed} />
        </>
    );
}
