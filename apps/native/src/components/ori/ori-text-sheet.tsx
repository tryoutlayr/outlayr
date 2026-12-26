import { BottomSheetModal, BottomSheetTextInput, BottomSheetView } from "@expo/ui/community/bottom-sheet";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import type { Ref } from "react";
import { View } from "react-native";

import { SheetGestureRoot } from "@/components/sheet-gesture-root";
import { ROUNDED, Text } from "@/components/text";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useTranslation } from "@/i18n/context";
import { mergeRefs } from "@/lib/merge-refs";
import { useColors } from "@/theme/use-colors";

export interface OriTextTarget {
    maxLength: number;
    multiline?: boolean;
    placeholder: string;
    title: string;
    value: string;
}

const FIELD_MIN_HEIGHT = 44;

export function OriTextSheet({
    onDone,
    onDismiss,
    ref,
    target,
}: {
    onDone: (value: string) => void;
    onDismiss: () => void;
    ref?: Ref<BottomSheetModal>;
    target: OriTextTarget | null;
}) {
    const colors = useColors();
    const t = useTranslation();
    const sheetBottom = useSheetBottomPadding(24);
    const sheetRef = useRef<BottomSheetModal>(null);
    const setRefs = mergeRefs(sheetRef, ref);
    const [seed, setSeed] = useState(target);
    const [value, setValue] = useState(target?.value ?? "");
    if (target !== seed) {
        setSeed(target);
        setValue(target?.value ?? "");
    }
    return (
        <BottomSheetModal
            backgroundStyle={{ backgroundColor: colors.background }}
            enableDynamicSizing
            enablePanDownToClose
            keyboardBehavior="interactive"
            keyboardBlurBehavior="restore"
            onDismiss={onDismiss}
            ref={setRefs}
        >
            <BottomSheetView style={{ paddingBottom: sheetBottom }}>
                <SheetGestureRoot style={{ alignSelf: "stretch" }}>
                    {target === null ? null : (
                        <View className="gap-4 px-5 pt-2">
                            <Text accessibilityRole="header" className="text-foreground font-sans-semibold text-title">
                                {target.title}
                            </Text>
                            <BottomSheetTextInput
                                accessibilityLabel={target.title}
                                autoCapitalize="words"
                                autoCorrect={false}
                                maxLength={target.maxLength}
                                multiline={target.multiline}
                                onChangeText={setValue}
                                placeholder={target.placeholder}
                                placeholderTextColor={colors.muted}
                                style={{
                                    borderColor: colors.border,
                                    borderRadius: 14,
                                    borderWidth: 1,
                                    color: colors.foreground,
                                    fontFamily: ROUNDED,
                                    fontSize: 17,
                                    minHeight: FIELD_MIN_HEIGHT,
                                    paddingHorizontal: 14,
                                    paddingVertical: 10,
                                    textAlignVertical: target.multiline ? "top" : "center",
                                }}
                                value={value}
                            />
                            <Button
                                className="rounded-full"
                                fullWidth
                                onPress={() => {
                                    onDone(value.trim());
                                    sheetRef.current?.dismiss();
                                }}
                                size="lg"
                                variant="primary"
                            >
                                {t("common.done")}
                            </Button>
                        </View>
                    )}
                </SheetGestureRoot>
            </BottomSheetView>
        </BottomSheetModal>
    );
}
