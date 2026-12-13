import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { useRef } from "react";

import { AccountPickerSheet } from "@/components/account-picker-sheet";
import { NewAccountSheet } from "@/components/voice/new-account-sheet";
import { useDatabase } from "@/contexts/local-data-context";
import { useBankAccounts } from "@/data/accounts";
import { suggestAccounts } from "@/domain/voice-entry";
import { useOnMount } from "@/lib/lifecycle";

// A voice review with an unknown account needs a live recording and a model reply, so this opens its sheets alone.
export function VoiceAccountFixture({ onDone, spoken }: { onDone: () => void; spoken: string }) {
    const db = useDatabase();
    const accounts = useBankAccounts(db);
    const pickerRef = useRef<BottomSheetModal>(null);
    const newAccountRef = useRef<BottomSheetModal>(null);
    const creating = useRef(false);
    useOnMount(() => {
        pickerRef.current?.present();
    });
    return (
        <>
            <AccountPickerSheet
                allowNone={false}
                createName={spoken}
                db={db}
                onCreate={() => {
                    creating.current = true;
                    pickerRef.current?.dismiss();
                }}
                onDismiss={() => {
                    if (creating.current) {
                        creating.current = false;
                        newAccountRef.current?.present();
                    }
                }}
                onSelect={onDone}
                ref={pickerRef}
                selectedId={null}
                suggestedIds={suggestAccounts(accounts, spoken).map((account) => account.id)}
            />
            <NewAccountSheet
                currency="USD"
                entryName={spoken}
                onCreate={() => {
                    newAccountRef.current?.dismiss();
                    onDone();
                    return Promise.resolve(true);
                }}
                ref={newAccountRef}
                saveEntry
            />
        </>
    );
}
