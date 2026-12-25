import Add01Icon from "@hugeicons-pro/core-stroke-rounded/Add01Icon";
import ArrowUp02Icon from "@hugeicons-pro/core-stroke-rounded/ArrowUp02Icon";
import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { ComponentRef, ReactNode, RefObject } from "react";
import { Pressable, View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TapMenu } from "@/components/tap-menu";
import { ROUNDED, TextInput } from "@/components/text";
import { cn } from "@/components/tw";
import type { PhotoSource } from "@/hooks/use-voice-entry";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { OriWaveform } from "./ori-waveform";

export type OriInputHandle = ComponentRef<typeof TextInput>;

const MAX_TEXT_LENGTH = 1000;

export const dockInset = (bottom: number) => Math.max(bottom, 16);

export interface OriDockProps {
    disabled?: boolean;
    inputRef: RefObject<OriInputHandle | null>;
    level: SharedValue<number>;
    listening: boolean;
    onAttach: (source: PhotoSource) => void;
    onCancel: () => void;
    onChangeText: (text: string) => void;
    onFocus: () => void;
    onSend: () => void;
    onStart: () => void;
    starting?: boolean;
    text: string;
}

export function OriDock({
    disabled = false,
    inputRef,
    level,
    listening,
    onAttach,
    onCancel,
    onChangeText,
    onFocus,
    onSend,
    onStart,
    starting = false,
    text,
}: OriDockProps) {
    const t = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const hasText = text.trim().length > 0;
    const recording = listening || starting;
    const showWaveform = recording && !hasText;
    const buttonDisabled = disabled || (!hasText && recording && starting);

    let buttonLabel = t("voice.action.speak");
    let onPress = onStart;
    if (hasText) {
        buttonLabel = t("voice.action.send");
        onPress = onSend;
    } else if (recording) {
        buttonLabel = t("voice.mic.finish");
        onPress = onCancel;
    }

    let buttonContent: ReactNode;
    if (hasText) {
        buttonContent = <HugeiconsIcon color={colors.background} icon={ArrowUp02Icon} size={21} strokeWidth={2.2} />;
    } else if (recording) {
        buttonContent = (
            <View
                style={{
                    backgroundColor: colors.accentForeground,
                    borderRadius: 3,
                    height: 14,
                    width: 14,
                }}
            />
        );
    } else {
        buttonContent = <HugeiconsIcon color={colors.background} icon={Mic01Icon} size={21} strokeWidth={2.2} />;
    }

    return (
        <View className="px-4 pt-2" style={{ paddingBottom: dockInset(insets.bottom) }}>
            <View className="bg-card border-border min-h-15 flex-row items-center gap-1 rounded-[32px] border p-2">
                <TapMenu
                    accessibilityLabel={t("voice.action.attach")}
                    items={
                        disabled
                            ? []
                            : [
                                  {
                                      icon: "camera",
                                      id: "camera",
                                      label: t("receipt.action.camera"),
                                      onPress: () => onAttach("camera"),
                                  },
                                  {
                                      icon: "photo.on.rectangle",
                                      id: "library",
                                      label: t("receipt.action.library"),
                                      onPress: () => onAttach("library"),
                                  },
                              ]
                    }
                    testID="ori-attach"
                >
                    <View className={cn("size-11 items-center justify-center", disabled && "opacity-[0.64]")}>
                        <HugeiconsIcon color={colors.foreground} icon={Add01Icon} size={22} strokeWidth={2.2} />
                    </View>
                </TapMenu>
                <View className="flex-1 justify-center">
                    <TextInput
                        accessibilityLabel={t("voice.input.placeholder")}
                        autoCapitalize="sentences"
                        autoCorrect
                        editable={!disabled}
                        maxLength={MAX_TEXT_LENGTH}
                        onChangeText={onChangeText}
                        onFocus={onFocus}
                        onSubmitEditing={() => {
                            if (hasText && !disabled) {
                                onSend();
                            }
                        }}
                        placeholder={showWaveform ? "" : t("voice.input.placeholder")}
                        placeholderTextColor={colors.muted}
                        ref={inputRef}
                        returnKeyType="send"
                        style={{
                            color: colors.foreground,
                            fontFamily: ROUNDED,
                            fontSize: 17,
                            minHeight: 44,
                            paddingVertical: 8,
                        }}
                        value={text}
                    />
                    {showWaveform ? (
                        <View className="bg-card absolute inset-0 justify-center" pointerEvents="none">
                            <OriWaveform level={level} />
                        </View>
                    ) : null}
                </View>
                <Pressable
                    accessibilityLabel={buttonLabel}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: buttonDisabled }}
                    className={cn(
                        "size-11 items-center justify-center rounded-full active:opacity-70",
                        showWaveform ? "bg-tint" : "bg-foreground",
                        buttonDisabled && "opacity-[0.64]"
                    )}
                    disabled={buttonDisabled}
                    hitSlop={4}
                    onPress={onPress}
                >
                    {buttonContent}
                </Pressable>
            </View>
        </View>
    );
}
