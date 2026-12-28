import Add01Icon from "@hugeicons-pro/core-stroke-rounded/Add01Icon";
import ArrowUp02Icon from "@hugeicons-pro/core-stroke-rounded/ArrowUp02Icon";
import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { ComponentRef, RefObject } from "react";
import { Platform, Pressable, View } from "react-native";
import type { SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { TapMenu } from "@/components/tap-menu";
import { ROUNDED, Text, TextInput } from "@/components/text";
import { cn } from "@/components/tw";
import type { PhotoSource } from "@/hooks/use-voice-entry";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { OriWaveform } from "./ori-waveform";

export type OriInputHandle = ComponentRef<typeof TextInput>;

const MAX_TEXT_LENGTH = 1000;

/** Android's inset ends right at the navigation buttons; the iPhone's leaves room above the home indicator. */
export const dockInset = (bottom: number) => Math.max(Platform.OS === "android" ? bottom + 12 : bottom, 16);

export interface OriDockProps {
    asks: boolean;
    disabled?: boolean;
    /** No more messages for now. The words being typed stay. */
    full?: boolean;
    inputRef: RefObject<OriInputHandle | null>;
    level: SharedValue<number>;
    listening: boolean;
    onAttach: (source: PhotoSource) => void;
    onCancel: () => void;
    onChangeText: (text: string) => void;
    onFinish: () => void;
    partial: string;
    onFocus: () => void;
    onSend: () => void;
    onStart: () => void;
    starting?: boolean;
    text: string;
}

export function OriDock({
    asks,
    disabled = false,
    full = false,
    inputRef,
    level,
    listening,
    onAttach,
    onCancel,
    onChangeText,
    onFinish,
    partial,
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
    const buttonDisabled = disabled || starting || (full && !recording);
    const sending = recording || hasText;
    const send = recording ? onFinish : onSend;

    return (
        <View className="px-4 pt-2" style={{ paddingBottom: dockInset(insets.bottom) }}>
            <View className="bg-card border-border rounded-[32px] border p-2">
                {recording ? (
                    <Text
                        className="text-foreground font-sans-semibold text-title px-3 pt-2"
                        numberOfLines={2}
                        ellipsizeMode="head"
                    >
                        {partial || t(starting ? "voice.state.starting" : "voice.listening.title")}
                    </Text>
                ) : null}
                <View className="min-h-11 flex-row items-center gap-1">
                    {recording ? (
                        <>
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={t("common.cancel")}
                                className="size-11 items-center justify-center"
                                onPress={onCancel}
                            >
                                <HugeiconsIcon color={colors.foreground} icon={Cancel01Icon} size={22} />
                            </Pressable>
                            <View className="flex-1 items-center">
                                <View className="h-8 w-36">{listening ? <OriWaveform level={level} /> : null}</View>
                            </View>
                        </>
                    ) : (
                        <>
                            <TapMenu
                                accessibilityLabel={t("voice.action.attach")}
                                items={
                                    disabled || full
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
                                <View
                                    className={cn(
                                        "size-11 items-center justify-center",
                                        (disabled || full) && "opacity-[0.64]"
                                    )}
                                >
                                    <HugeiconsIcon
                                        color={colors.foreground}
                                        icon={Add01Icon}
                                        size={22}
                                        strokeWidth={2.2}
                                    />
                                </View>
                            </TapMenu>
                            <View className="flex-1 justify-center">
                                {asks ? (
                                    // Not the field itself: iOS gives it the focus back once the question closes,
                                    // which would ask again.
                                    <Pressable
                                        accessibilityRole="button"
                                        className="min-h-11 justify-center"
                                        disabled={disabled}
                                        onPress={onFocus}
                                    >
                                        <Text className="text-muted text-body" numberOfLines={1}>
                                            {text || t("voice.input.placeholder")}
                                        </Text>
                                    </Pressable>
                                ) : (
                                    <TextInput
                                        accessibilityLabel={t("voice.input.placeholder")}
                                        autoCapitalize="sentences"
                                        autoCorrect
                                        editable={!disabled}
                                        maxLength={MAX_TEXT_LENGTH}
                                        onChangeText={onChangeText}
                                        onFocus={onFocus}
                                        onSubmitEditing={() => {
                                            if (hasText && !buttonDisabled) {
                                                onSend();
                                            }
                                        }}
                                        placeholder={t("voice.input.placeholder")}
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
                                )}
                            </View>
                        </>
                    )}
                    <Pressable
                        accessibilityLabel={t(sending ? "voice.action.send" : "voice.action.speak")}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: buttonDisabled }}
                        className={cn(
                            "bg-foreground size-11 items-center justify-center rounded-full active:opacity-70",
                            buttonDisabled && "opacity-[0.64]"
                        )}
                        disabled={buttonDisabled}
                        hitSlop={4}
                        onPress={sending ? send : onStart}
                    >
                        <HugeiconsIcon
                            color={colors.background}
                            icon={sending ? ArrowUp02Icon : Mic01Icon}
                            size={21}
                            strokeWidth={2.2}
                        />
                    </Pressable>
                </View>
            </View>
        </View>
    );
}
