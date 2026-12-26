import { Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CloseToolbar } from "@/components/close-toolbar";
import { RestingSheetFrame } from "@/components/resting-sheet-frame";
import { ScreenHeader } from "@/components/screen-header";
import { TransactionForm } from "@/components/transaction-form";
import { useDatabase } from "@/contexts/local-data-context";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useDiscardGuard } from "@/hooks/use-discard-guard";
import { useTranslation } from "@/i18n/context";
import { heightDetent, LARGE_SHEET_TOP_INSET } from "@/lib/sheet-detents";
import { entrySeed } from "@/state/entry-params";
import type { EntryParams } from "@/state/entry-params";

const KEYPAD_HEIGHT = 510;
const ANDROID_KEYPAD_HEIGHT = 526;

export default function KeypadScreen() {
    // `startRow` attributes a completed expense to the empty Log.
    const { categoryId, startRow } = useLocalSearchParams<Pick<EntryParams, "categoryId"> & { startRow?: string }>();
    const db = useDatabase();
    const t = useTranslation();
    const [expanded, setExpanded] = useState(false);
    const { handOff, leave, setDirty } = useDiscardGuard();
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const large = useAccessibilityTextSize();
    const fullHeight = expanded || large;
    const detent = fullHeight ? 1 : heightDetent(KEYPAD_HEIGHT + Math.max(insets.bottom, 12), height, insets);
    const available = height - LARGE_SHEET_TOP_INSET;
    // Android reads detents only at creation. Its entry sheet measures this frame instead.
    const frame = fullHeight ? available : Math.min(available, ANDROID_KEYPAD_HEIGHT + insets.bottom);

    return (
        <>
            {Platform.OS === "ios" ? (
                // The header stays on, empty: hiding it remounts the sheet, which loses its height and its state.
                <Stack.Screen options={{ sheetAllowedDetents: [detent], sheetGrabberVisible: !expanded }} />
            ) : null}
            {expanded ? (
                <>
                    <ScreenHeader title={t("transaction.new.title")} />
                    <CloseToolbar placement="left" />
                </>
            ) : null}
            <RestingSheetFrame height={frame}>
                <TransactionForm
                    db={db}
                    fromEmptyLog={startRow === "log"}
                    keypad={{ expand: () => setExpanded(true), expanded }}
                    mode="create"
                    onDirtyChange={setDirty}
                    onDone={leave}
                    onHandOff={handOff}
                    seed={entrySeed({ categoryId })}
                />
            </RestingSheetFrame>
        </>
    );
}
