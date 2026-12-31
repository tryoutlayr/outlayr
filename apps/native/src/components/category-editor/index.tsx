import { Stack } from "expo-router";
import { useRef, useState } from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";
import type { TextInputInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { EditorCta } from "@/components/editor-cta";
import { CTA_BOTTOM_PADDING, CTA_HEIGHT, HEADER_HEIGHT } from "@/components/editor-style";
import { LARGEST_STANDARD_FONT_SCALE } from "@/hooks/use-accessibility-text-size";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import { heightDetent, LARGE_ONLY } from "@/lib/sheet-detents";

import { CategoryFormBody } from "./form-body";
import { useCategoryForm } from "./use-category-form";
import type { CategoryEditorProps } from "./use-category-form";

export default function CategoryEditor(props: CategoryEditorProps) {
    const surface = useSheetSurface();
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const [ctaHeight, setCtaHeight] = useState(CTA_HEIGHT);
    const [contentHeight, setContentHeight] = useState<number | null>(null);
    const nameRef = useRef<TextInputInstance>(null);
    const { canSave, hasColor, ctaLabel, draft, fields, isSubmitting, name, openPicker, submit, subcategories, tint } =
        useCategoryForm(props, { ref: nameRef });

    const measured =
        contentHeight !== null && contentHeight > 0 ? heightDetent(contentHeight, windowHeight, insets) : null;

    return (
        <View style={{ backgroundColor: surface, flex: 1 }}>
            <Stack.Screen
                options={measured === null ? {} : { sheetAllowedDetents: measured >= 1 ? LARGE_ONLY : [measured, 1] }}
            />

            <ScrollView
                automaticallyAdjustKeyboardInsets
                contentContainerStyle={{
                    paddingBottom: ctaHeight + CTA_BOTTOM_PADDING + insets.bottom,
                    paddingHorizontal: 16,
                    paddingTop: HEADER_HEIGHT,
                }}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                onContentSizeChange={(_, height) => setContentHeight(height)}
                style={{ flex: 1 }}
            >
                <CategoryFormBody
                    hasColor={hasColor}
                    draft={draft}
                    fields={fields}
                    name={name}
                    nameFieldRef={nameRef}
                    onOpenPicker={openPicker}
                    subcategories={subcategories}
                    tint={tint}
                />
            </ScrollView>

            <View className="bottom-safe-offset-2 absolute right-0 left-0 px-5" pointerEvents="box-none">
                <View onLayout={(event) => setCtaHeight(event.nativeEvent.layout.height)}>
                    <EditorCta
                        busy={isSubmitting}
                        canSave={canSave}
                        label={ctaLabel}
                        maxFontSizeMultiplier={LARGEST_STANDARD_FONT_SCALE}
                        onPress={submit}
                    />
                </View>
            </View>
        </View>
    );
}
