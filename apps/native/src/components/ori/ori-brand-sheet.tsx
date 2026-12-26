import { useAtomValue } from "@effect/atom-react/Hooks";
import { BottomSheetModal, BottomSheetTextInput, BottomSheetView } from "@expo/ui/community/bottom-sheet";
import { searchInstitutions } from "@outlayr/money/institution-map";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useState } from "react";
import type { RefObject } from "react";
import { View } from "react-native";

import { ChoiceRow } from "@/components/list/list-row";
import { FIT_CONTENT, SheetGestureRoot } from "@/components/sheet-gesture-root";
import { ROUNDED, Text } from "@/components/text";
import { InstallmentAppMark } from "@/components/transaction-form/stage/step-account-installments";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { websiteDomain } from "@/domain/merchant-website";
import type { Brand } from "@/domain/ori-brand";
import { useMerchantMark } from "@/hooks/use-merchant-mark";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import { useTranslation } from "@/i18n/context";
import { useTimers } from "@/lib/lifecycle";
import { fetchedLogosAtom, logoDomainsKey } from "@/state/merchant-logos";
import { useColors } from "@/theme/use-colors";

/** What a sheet holds above the keyboard. */
const MAX_FOUND = 4;
/** Half an address is one too, so the logo waits until they stop typing. */
const TYPING_MS = 600;

function WebsiteRow({ domain, onPick }: { domain: string; onPick: (brand: Brand) => void }) {
    const t = useTranslation();
    const mark = useMerchantMark(null, domain);
    const result = useAtomValue(fetchedLogosAtom(logoDomainsKey([domain])));
    if (mark === null) {
        const looked = AsyncResult.isSuccess(result) && result.value.size > 0;
        return looked ? (
            <Text accessibilityLiveRegion="polite" className="text-muted text-footnote py-3.5">
                {t("voice.brand.missing", { domain })}
            </Text>
        ) : null;
    }
    return (
        <ChoiceRow
            label={domain}
            leading={<InstallmentAppMark domain={domain} />}
            onPress={() => onPick({ domain, name: domain })}
            selected={false}
        />
    );
}

/** `current` is the domain worn now, undefined when nothing is picked yet. Picking null takes the logo off. */
export function OriBrandSheet({
    current,
    onDismiss,
    onPick,
    ref,
}: {
    current: string | null | undefined;
    onDismiss: () => void;
    onPick: (brand: Brand | null) => void;
    ref: RefObject<BottomSheetModal | null>;
}) {
    const t = useTranslation();
    const colors = useColors();
    const surface = useSheetSurface();
    const sheetBottom = useSheetBottomPadding(24);
    const timers = useTimers();
    const [query, setQuery] = useState("");
    const [website, setWebsite] = useState<string | null>(null);
    const found = searchInstitutions(query).slice(0, MAX_FOUND);

    const change = (text: string) => {
        setQuery(text);
        setWebsite(null);
        timers.clear();
        const domain = websiteDomain(text);
        if (domain !== null) {
            timers.after(TYPING_MS, () => setWebsite(domain));
        }
    };
    const pick = (brand: Brand | null) => {
        onPick(brand);
        ref.current?.dismiss();
    };
    return (
        <BottomSheetModal
            backgroundStyle={{ backgroundColor: surface }}
            enableDynamicSizing
            enablePanDownToClose
            keyboardBehavior="interactive"
            keyboardBlurBehavior="restore"
            onDismiss={() => {
                timers.clear();
                setQuery("");
                setWebsite(null);
                onDismiss();
            }}
            ref={ref}
        >
            <BottomSheetView style={{ paddingBottom: sheetBottom }}>
                <SheetGestureRoot style={FIT_CONTENT}>
                    <View className="gap-3 px-5 pt-2">
                        <Text accessibilityRole="header" className="text-foreground font-sans-semibold text-title">
                            {t("voice.brand.choose")}
                        </Text>
                        <BottomSheetTextInput
                            accessibilityLabel={t("voice.brand.field")}
                            autoCapitalize="none"
                            autoCorrect={false}
                            autoFocus
                            onChangeText={change}
                            placeholder={t("voice.brand.field")}
                            placeholderTextColor={colors.muted}
                            returnKeyType="done"
                            style={{
                                borderColor: colors.border,
                                borderRadius: 14,
                                borderWidth: 1,
                                color: colors.foreground,
                                fontFamily: ROUNDED,
                                fontSize: 17,
                                minHeight: 44,
                                paddingHorizontal: 14,
                                paddingVertical: 10,
                            }}
                            value={query}
                        />
                        <View>
                            {found.map(({ domain, label }) => (
                                <ChoiceRow
                                    detail={domain}
                                    key={`${domain}:${label}`}
                                    label={label}
                                    leading={<InstallmentAppMark domain={domain} />}
                                    onPress={() => pick({ domain, name: label })}
                                    selected={domain === current}
                                />
                            ))}
                            {website === null || found.some(({ domain }) => domain === website) ? null : (
                                <WebsiteRow domain={website} onPick={pick} />
                            )}
                            <ChoiceRow
                                label={t("voice.brand.none")}
                                onPress={() => pick(null)}
                                selected={current === null}
                            />
                        </View>
                    </View>
                </SheetGestureRoot>
            </BottomSheetView>
        </BottomSheetModal>
    );
}
