import * as Option from "effect/Option";
import { useLocalSearchParams } from "expo-router";

import { CloseToolbar } from "@/components/close-toolbar";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { PaydayScreen } from "@/screens/payday";
import { decodePaydayPrefill, PAYDAY_RHYTHMS } from "@/screens/payday/types";

export default function PaydayRoute() {
    const { leave, setDirty } = useDiscardGuard();
    const params = useLocalSearchParams<{ prefill?: string; rhythm?: string }>();
    const rhythm = PAYDAY_RHYTHMS.find((known) => known === params.rhythm) ?? "monthly";
    const prefill = Option.getOrNull(decodePaydayPrefill(params.prefill));

    return (
        <>
            <CloseToolbar placement="left" />
            <PaydayScreen onDirtyChange={setDirty} onDone={leave} prefill={prefill} rhythm={rhythm} />
        </>
    );
}
