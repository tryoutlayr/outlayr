import { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { useRef, useState } from "react";
import type { Ref } from "react";
import { Platform, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useLocalData } from "@/contexts/local-data-context";
import { useFavouriteCurrencies } from "@/data/favourite-currencies";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import { useToggleFavouriteCurrency } from "@/hooks/use-toggle-favourite-currency";
import { useTranslation } from "@/i18n/context";
import { mergeRefs } from "@/lib/merge-refs";
import { WIDE_MIN_WIDTH } from "@/navigation/screen-frame";

import { CURRENCY_PICKER_SHEET, CurrencyPickerChrome } from "./currency-picker-chrome";
import { CurrencyPickerList } from "./currency-picker-list";
import { SheetGestureRoot } from "./sheet-gesture-root";

interface CurrencyPickerSheetProps {
    onSelect: (code: string) => void;
    ref?: Ref<BottomSheetModal>;
    selected: string;
}

const SHORT_DETENT = 0.55;
/** On the open Duo the window fraction is 368pt and shows barely two rows; this opens tall on that display. */
const WIDE_PICKER_HEIGHT = 560;
/** `@expo/ui` pads the sheet's content box out from the drag indicator. */
export const SHEET_TOP_PADDING = 16;
/** The gap iOS leaves above a sheet's card. */
export const SHEET_CARD_GAP = 10;

export function CurrencyPickerSheet({ selected, onSelect, ref }: CurrencyPickerSheetProps) {
    const surface = useSheetSurface();
    const { height, width } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    // The window, not the host's column: the modal presents over the whole screen.
    // Android's sheet has one height, the full one, so only iOS grows.
    const wide = Platform.OS === "ios" && width >= WIDE_MIN_WIDTH;
    const detent = wide ? Math.min(1, Math.max(SHORT_DETENT, WIDE_PICKER_HEIGHT / height)) : SHORT_DETENT;
    // A fraction detent is a fraction of the sheet's own height, not the window's, so this errs under: too tall hangs
    // the list past the short detent, too short only shows the sheet's background for a frame.
    const floor = (height - insets.top - insets.bottom - SHEET_CARD_GAP) * detent;
    const sheetRef = useRef<BottomSheetModal>(null);
    const setRefs = mergeRefs(sheetRef, ref);
    // The native field holds its own text, so each opening gets a new one along with an empty query.
    const [opening, setOpening] = useState(0);
    const [query, setQuery] = useState("");
    const t = useTranslation();
    const sheetBottom = useSheetBottomPadding(32);
    // Nullable `db`, not `useDatabase()`: some hosts' callers sit above the splash gate, where that throws.
    const { db } = useLocalData();
    const favourites = useFavouriteCurrencies(db);

    const onToggleFavourite = useToggleFavouriteCurrency(db);

    return (
        <BottomSheetModal
            // Solid, not the default translucent material: the rows are opaque and no solid colour can match a blur.
            backgroundStyle={{ backgroundColor: surface }}
            enableDynamicSizing={false}
            enablePanDownToClose
            onDismiss={() => {
                setQuery("");
                setOpening((current) => current + 1);
            }}
            ref={setRefs}
            snapPoints={[`${detent * 100}%`, "100%"]}
            {...CURRENCY_PICKER_SHEET}
        >
            <SheetGestureRoot fill>
                <CurrencyPickerChrome
                    key={opening}
                    onChangeText={setQuery}
                    onClose={() => sheetRef.current?.dismiss()}
                    placeholder={t("onboarding.currency.picker.searchPlaceholder")}
                    // The sheet lays content into a `{flexGrow:1, height:0}` box, so auto-sized children measure
                    // zero while it animates in and it presents blank. Flex still takes over at the taller detent.
                    style={{ minHeight: floor }}
                    title={t("onboarding.currency.picker.title")}
                    value={query}
                >
                    <CurrencyPickerList
                        contentContainerStyle={{ paddingBottom: sheetBottom, paddingHorizontal: 20 }}
                        favourites={favourites}
                        onSelect={onSelect}
                        onToggleFavourite={db === null ? null : onToggleFavourite}
                        query={query}
                        selected={selected}
                        surface={surface}
                    />
                </CurrencyPickerChrome>
            </SheetGestureRoot>
        </BottomSheetModal>
    );
}
