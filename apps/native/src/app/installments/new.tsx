import { isPickableCurrency } from "@outlayr/money/currency";
import { useLocalSearchParams } from "expo-router";

import { MAX_NAME_LENGTH } from "@/components/transaction-form/stage/step-merchant";
import { amountParam, readTermParams, singleParam } from "@/domain/installment-link";
import type { TermParams } from "@/domain/installment-link";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { EditInstallmentPurchase } from "@/screens/installments/edit-purchase";
import { NewInstallmentPurchase } from "@/screens/installments/new-purchase";

const EPOCH_MS = /^-?\d+$/;
const DAY_MS = 86_400_000;
// A link can carry any day; one far from today leaves no room to schedule every payment.
const PURCHASE_SPAN_MS = 50 * 366 * DAY_MS;

function currencyParam(value: string | undefined) {
    return value !== undefined && isPickableCurrency(value) ? value : undefined;
}

function nameParam(value: string | undefined) {
    const name = value?.trim() ?? "";
    return name === "" ? undefined : name.slice(0, MAX_NAME_LENGTH);
}

function dayParam(value: string | undefined) {
    if (value === undefined || !EPOCH_MS.test(value)) {
        return undefined;
    }
    const ms = Number(value);
    return Math.abs(ms - Date.now()) <= PURCHASE_SPAN_MS ? new Date(ms) : undefined;
}

// Ids are uuids and a tag's name is a single line, so a line break separates either.
function listParam(value: string | undefined) {
    return value === undefined || value === "" ? [] : value.split("\n");
}

export default function NewInstallmentPurchaseRoute() {
    const { handOff, leave, setDirty } = useDiscardGuard();
    const params = useLocalSearchParams<
        TermParams & {
            accountId?: string | string[];
            amount?: string | string[];
            categoryId?: string | string[];
            currency?: string | string[];
            day?: string | string[];
            name?: string | string[];
            planId?: string | string[];
            tagIds?: string | string[];
            tagNames?: string | string[];
        }
    >();
    const planId = singleParam(params.planId);

    if (planId !== undefined) {
        return <EditInstallmentPurchase onDirtyChange={setDirty} onDone={leave} planId={planId} />;
    }

    return (
        <NewInstallmentPurchase
            accountId={singleParam(params.accountId)}
            amount={amountParam(params.amount)}
            categoryId={singleParam(params.categoryId)}
            currency={currencyParam(singleParam(params.currency))}
            day={dayParam(singleParam(params.day))}
            name={nameParam(singleParam(params.name))}
            onDirtyChange={setDirty}
            onDone={leave}
            onHandOff={handOff}
            tags={{
                pendingNames: listParam(singleParam(params.tagNames)),
                tagIds: listParam(singleParam(params.tagIds)),
            }}
            terms={readTermParams(params)}
        />
    );
}
