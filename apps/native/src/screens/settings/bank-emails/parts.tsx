import Copy01Icon from "@hugeicons-pro/core-stroke-rounded/Copy01Icon";
import Mail01Icon from "@hugeicons-pro/core-stroke-rounded/Mail01Icon";
import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { resolveInstitutionDomain } from "@outlayr/money/institution-map";
import { Image } from "expo-image";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Clipboard, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SvgXml } from "react-native-svg";

import outlookMark from "@/assets/images/mail/outlook.png";
import { BusyText } from "@/components/busy-text";
import { CategoryIconTile } from "@/components/category-icon-tile";
import { EditorCta } from "@/components/editor-cta";
import { InlineFailure } from "@/components/form/inline-failure";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { RECOGNIZED_BANKS } from "@/domain/bank-email-guide";
import type { MailService } from "@/domain/bank-email-guide";
import { useLongWait } from "@/hooks/use-long-wait";
import { useMerchantMark } from "@/hooks/use-merchant-mark";
import { useTranslation } from "@/i18n/context";
import { useOnMount, useTimers } from "@/lib/lifecycle";
import { emailSupport } from "@/lib/support-link";
import { useHaptics } from "@/lib/use-haptics";
import { useReadableGutter } from "@/navigation/screen-frame";
import { useColors } from "@/theme/use-colors";

import { BankGlyph } from "../bank-parts";

const COPIED_MS = 1500;
const LOAD_PATIENCE_MS = 8000;

export const MAIL_NAMES = { gmail: "Gmail", outlook: "Outlook" } as const satisfies Record<MailService, string>;

const GMAIL_MARK =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 193"><path fill="#4285f4" d="M58.182 192.05V93.14L27.507 65.077L0 49.504v125.091c0 9.658 7.825 17.455 17.455 17.455z"/><path fill="#34a853" d="M197.818 192.05h40.727c9.659 0 17.455-7.826 17.455-17.455V49.505l-31.156 17.837l-27.026 25.798z"/><path fill="#ea4335" d="m58.182 93.14l-4.174-38.647l4.174-36.989L128 69.868l69.818-52.364l4.669 34.992l-4.669 40.644L128 145.504z"/><path fill="#fbbc04" d="M197.818 17.504V93.14L256 49.504V26.231c0-21.585-24.64-33.89-41.89-20.945z"/><path fill="#c5221f" d="m0 49.504l26.759 20.07L58.182 93.14V17.504L41.89 5.286C24.61-7.66 0 4.646 0 26.23z"/></svg>';

export function MailMark({ service, size = 20 }: { service: MailService; size?: number }) {
    return service === "gmail" ? (
        <SvgXml height={size} width={size} xml={GMAIL_MARK} />
    ) : (
        <Image accessible={false} source={outlookMark} style={{ height: size, width: size }} />
    );
}

export function BankNameMark({ name, size = 20 }: { name: string; size?: number }) {
    const colors = useColors();
    const known = RECOGNIZED_BANKS.find((bank) => bank.name === name)?.domains[0] ?? null;
    const uri = useMerchantMark(null, resolveInstitutionDomain(name) ?? known);
    if (uri === null) {
        return <BankGlyph size={size} />;
    }
    return (
        <CategoryIconTile
            color={colors.muted}
            icon={null}
            imageUri={uri}
            radius={Math.round(size / 4)}
            size={size}
            type="solid"
        />
    );
}

export function EnvelopeMark() {
    return <HugeiconsIcon color={useColors().foreground} icon={Mail01Icon} size={20} strokeWidth={1.9} />;
}

export interface StepAction {
    busy?: string | null;
    disabled?: boolean;
    label: string;
    onPress: () => void;
    secondary?: boolean;
}

interface StepScreenProps {
    action?: StepAction;
    children: ReactNode;
    link?: { label: string; onPress: () => void };
}

function ActionButton({ busy = null, disabled = false, label, onPress, secondary = false }: StepAction) {
    const colors = useColors();
    const slow = useLongWait(busy !== null);
    if (!secondary && !(busy !== null && slow)) {
        return <EditorCta busy={busy !== null} canSave={!disabled} label={label} onPress={onPress} />;
    }
    return (
        <Button
            className="rounded-full"
            disabled={disabled || busy !== null}
            fullWidth
            onPress={onPress}
            size="md"
            variant={secondary ? "secondary" : "primary"}
        >
            {busy !== null && slow ? (
                <BusyText
                    className="text-[16px] font-medium"
                    color={secondary ? colors.foreground : colors.primaryForeground}
                >
                    {busy}
                </BusyText>
            ) : (
                label
            )}
        </Button>
    );
}

export function StepScreen({ action, children, link }: StepScreenProps) {
    const insets = useSafeAreaInsets();
    const paddingHorizontal = useReadableGutter(20);
    return (
        <View className="bg-background android:bg-m3-surface flex-1">
            <SettingsScreen>{children}</SettingsScreen>
            {action === undefined && link === undefined ? null : (
                <View className="gap-1 pt-1" style={{ paddingBottom: insets.bottom + 8, paddingHorizontal }}>
                    {link === undefined ? null : (
                        <View className="items-center">
                            <TextLink {...link} />
                        </View>
                    )}
                    {action === undefined ? null : <ActionButton {...action} />}
                </View>
            )}
        </View>
    );
}

/** Offline, Convex keeps a query waiting with no error, so a long wait says so. The screen still fills in by itself. */
export function LoadingStep() {
    const t = useTranslation();
    const timers = useTimers();
    const [late, setLate] = useState(false);
    useOnMount(() => timers.after(LOAD_PATIENCE_MS, () => setLate(true)));
    return (
        <SettingsScreen>
            <View className="pt-4">
                <InlineFailure message={late ? t("settings.bankEmails.failed") : null} />
            </View>
        </SettingsScreen>
    );
}

export function StepHeading({ body, title }: { body?: string; title: string }) {
    return (
        <View className="gap-2 pt-5">
            <Text
                accessibilityRole="header"
                className="font-sans-bold text-foreground text-[28px] leading-[33px] tracking-tight"
            >
                {title}
            </Text>
            {body === undefined ? null : <Body>{body}</Body>}
        </View>
    );
}

export function Body({ children, className }: { children: string; className?: string }) {
    return <Text className={cn("text-foreground text-body leading-[23px]", className)}>{children}</Text>;
}

export function Note({ children, className }: { children: string; className?: string }) {
    return <Text className={cn("text-muted text-subtitle leading-[21px]", className)}>{children}</Text>;
}

export function TextLink({
    destructive = false,
    label,
    onPress,
}: {
    destructive?: boolean;
    label: string;
    onPress: () => void;
}) {
    return (
        <Pressable
            accessibilityRole="button"
            className="justify-center self-start active:opacity-60"
            hitSlop={{ left: 12, right: 12 }}
            onPress={onPress}
            style={{ minHeight: 44 }}
        >
            <Text className={cn("text-subtitle font-sans-semibold", destructive ? "text-danger" : "text-tint")}>
                {label}
            </Text>
        </Pressable>
    );
}

/** Sits on a section's title line, where a full-height target would push the rule down. */
export function SectionLink({
    disabled = false,
    label,
    onPress,
}: {
    disabled?: boolean;
    label: string;
    onPress: () => void;
}) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            className={cn("active:opacity-60", disabled && "opacity-40")}
            disabled={disabled}
            hitSlop={12}
            onPress={onPress}
        >
            <Text className="text-tint text-subtitle font-sans-semibold">{label}</Text>
        </Pressable>
    );
}

export function CopyField({ label, value }: { label: string; value: string }) {
    const t = useTranslation();
    const colors = useColors();
    const haptics = useHaptics();
    const timers = useTimers();
    const [copied, setCopied] = useState(false);
    const reset = useRef<(() => void) | null>(null);
    return (
        <Pressable
            accessibilityHint={t("common.copy")}
            accessibilityLabel={copied ? t("common.copied") : `${label}, ${value}`}
            accessibilityRole="button"
            className="border-border bg-card flex-row items-center gap-3 rounded-[10px] border px-3 py-2.5 active:opacity-60"
            onPress={() => {
                Clipboard.setString(value);
                haptics("success");
                reset.current?.();
                setCopied(true);
                reset.current = timers.after(COPIED_MS, () => setCopied(false));
            }}
            style={{ minHeight: 44 }}
        >
            <Text className="text-foreground flex-1 font-mono text-[14px] leading-[19px]">{value}</Text>
            <HugeiconsIcon
                color={copied ? colors.income : colors.muted}
                icon={copied ? Tick02Icon : Copy01Icon}
                size={18}
                strokeWidth={copied ? 2.4 : 1.9}
            />
        </Pressable>
    );
}

export function NumberedRow({ children, index }: { children: string; index: number }) {
    return (
        <View className="border-border flex-row gap-3 border-b py-3.5">
            <Text className="text-muted text-body font-sans-semibold w-5 text-center tabular-nums">{index}</Text>
            <Text className="text-foreground text-body flex-1 leading-[21px]">{children}</Text>
        </View>
    );
}

export function useGetHelp() {
    const t = useTranslation();
    return {
        label: t("settings.bankEmails.getHelp"),
        onPress: () => emailSupport(t("settings.bankEmails.helpSubject")),
    };
}
