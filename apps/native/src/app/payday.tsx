import * as Option from "effect/Option";
import { useLocalSearchParams } from "expo-router";

import { CloseToolbar } from "@/components/close-toolbar";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { PaydayScreen } from "@/screens/payday";
import type { PaydayRhythmParam } from "@/screens/payday";
import { decodePaydayPrefill } from "@/screens/payday/types";

const RHYTHMS: readonly PaydayRhythmParam[] = ["monthly", "twice", "weekly", "fortnightly", "varies"];

export default function PaydayRoute() {
    const { leave, setDirty } = useDiscardGuard();
    const params = useLocalSearchParams<{ prefill?: string; rhythm?: string }>();
    const rhythm = RHYTHMS.find((known) => known === params.rhythm) ?? "monthly";
    const prefill = Option.getOrNull(decodePaydayPrefill(params.prefill));

    return (
        <>
            <CloseToolbar placement="left" />
            <PaydayScreen onDirtyChange={setDirty} onDone={leave} prefill={prefill} rhythm={rhythm} />
        </>
    );
}
