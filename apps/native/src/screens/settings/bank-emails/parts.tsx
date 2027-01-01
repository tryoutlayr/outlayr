import BankIcon from "@hugeicons-pro/core-solid-rounded/BankIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { resolveInstitutionDomain } from "@outlayr/money/institution-map";
import { merchantKey } from "@outlayr/money/merchant-key";
import { Image } from "expo-image";
import { Stack } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Clipboard, Platform, Pressable, View } from "react-native";

import outlookMark from "@/assets/images/mail/outlook.png";
import { BusyText } from "@/components/busy-text";
import { CategoryIconTile } from "@/components/category-icon-tile";
import { EditorCta } from "@/components/editor-cta";
import { InlineFailure } from "@/components/form/inline-failure";
import { useArea } from "@/components/settings/area-context";
import { AreaPage } from "@/components/settings/area-page";
import { ConnectionLogo } from "@/components/settings/connection-logo";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { LogoStack, LogoTile } from "@/components/settings/logo-tile";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { RECOGNIZED_BANKS } from "@/domain/bank-email-guide";
import type { MailService } from "@/domain/bank-email-guide";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLongWait } from "@/hooks/use-long-wait";
import { useMerchantMark } from "@/hooks/use-merchant-mark";
import { useTranslation } from "@/i18n/context";
import { useOnMount, useTimers } from "@/lib/lifecycle";
import { emailSupport } from "@/lib/support-link";
import { useHaptics } from "@/lib/use-haptics";
import { ScreenChrome } from "@/navigation/list-detail";
import { useColors } from "@/theme/use-colors";

import { BankGlyph } from "../bank-parts";

const COPIED_MS = 1500;
const LOAD_PATIENCE_MS = 8000;
/** A logo at the right of the coloured top. */
const TOP_LOGO = 40;
/** Outlook's mark fills more of its own canvas than Gmail's. */
const OUTLOOK_SHARE = 0.6;
const ACTION_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-tint";

export const MAIL_NAMES = { gmail: "Gmail", outlook: "Outlook" } as const satisfies Record<MailService, string>;

export function MailLogo({ service, size = TOP_LOGO }: { service: MailService; size?: number }) {
    if (service === "gmail") {
        return <ConnectionLogo id="gmail" size={size} />;
    }
    const mark = size * OUTLOOK_SHARE;
    return (
        <LogoTile size={size}>
            <Image accessible={false} source={outlookMark} style={{ height: mark, width: mark }} />
        </LogoTile>
    );
}

/** A sender Outlayr does not know goes by its domain, and chase.example.org must not wear Chase's logo. */
function bankDomain(name: string): string | null {
    const known = RECOGNIZED_BANKS.find((bank) => bank.name === name)?.domains[0];
    const domain = known ?? resolveInstitutionDomain(merchantKey(name));
    const lookalike = known === undefined && /^\S+\.\S+$/u.test(name) && !`.${name}`.endsWith(`.${domain}`);
    return lookalike ? null : domain;
}

function useBankMark(name: string): string | null {
    return useMerchantMark(null, bankDomain(name));
}

/** For the rows of these pages. `BankNameMark` is for the Log's, which stay small. */
export function BankTile({ name, size = CONNECTION_ROW_LOGO }: { name: string; size?: number }) {
    const colors = useColors();
    const uri = useBankMark(name);
    return uri === null ? (
        <LogoTile background={colors.border} size={size}>
            <HugeiconsIcon color={colors.foreground} icon={BankIcon} size={Math.round(size * 0.55)} />
        </LogoTile>
    ) : (
        <LogoTile size={size}>
            <Image accessible={false} contentFit="cover" source={uri} style={{ height: size, width: size }} />
        </LogoTile>
    );
}

/** Up to three banks at the right of the coloured top. Undefined for none, which leaves the words their room. */
export function banksArt(names: readonly string[]): ReactNode {
    const [only, ...others] = names;
    if (only === undefined) {
        return undefined;
    }
    return others.length === 0 ? (
        <BankTile name={only} size={TOP_LOGO} />
    ) : (
        <LogoStack
            logos={names.slice(0, 3).map((name) => ({ id: name, logo: <BankTile name={name} size={30} /> }))}
            size={30}
        />
    );
}

export function BankNameMark({ name, size = 20 }: { name: string; size?: number }) {
    const colors = useColors();
    const uri = useBankMark(name);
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

export interface StepAction {
    busy?: string | null;
    disabled?: boolean;
    label: string;
    onPress: () => void;
}

function ActionButton({ busy = null, disabled = false, label, onPress }: StepAction) {
    const colors = useColors();
    const slow = useLongWait(busy !== null);
    if (busy === null || !slow) {
        return <EditorCta busy={busy !== null} canSave={!disabled} label={label} onPress={onPress} />;
    }
    return (
        <Button className="rounded-full" disabled fullWidth onPress={onPress} size="md" variant="primary">
            <BusyText className="text-[16px] font-medium" color={colors.primaryForeground}>
                {busy}
            </BusyText>
        </Button>
    );
}

export interface LinkAction {
    destructive?: boolean;
    label: string;
    onPress: () => void;
    /** Opens a web page. */
    web?: boolean;
}

interface StepScreenProps {
    action?: StepAction;
    children?: ReactNode;
    /** What the coloured top says: `AreaPicture`, or `AreaPicture` and a card. */
    header?: ReactNode;
    link?: LinkAction;
    /** For the header, when it is not the feature's name. */
    title?: string;
    /** The last thing on the page. */
    trailing?: ReactNode;
}

export function StepScreen({ action, children, header, link, title, trailing }: StepScreenProps) {
    const t = useTranslation();
    return (
        <AreaPage area="automation" header={header} title={title ?? t("nav.settings.bankEmails")}>
            {title === undefined ? null : (
                <ScreenChrome>
                    <Stack.Screen options={{ title }} />
                </ScreenChrome>
            )}
            {children}
            {action === undefined ? null : (
                <View className="pt-1">
                    <ActionButton {...action} />
                </View>
            )}
            {link === undefined ? null : <CenteredLink {...link} />}
            {trailing}
        </AreaPage>
    );
}

/** Offline, Convex keeps a query waiting with no error, so a long wait says so. The screen still fills in by itself. */
export function LoadingStep() {
    const t = useTranslation();
    const timers = useTimers();
    const [late, setLate] = useState(false);
    useOnMount(() => timers.after(LOAD_PATIENCE_MS, () => setLate(true)));
    return (
        <StepScreen>
            <InlineFailure message={late ? t("settings.bankEmails.failed") : null} />
        </StepScreen>
    );
}

/** A card on the coloured top, as wide as the ones below it, under a label in the area's own ink. */
export function TopCard({ children, label }: { children: ReactNode; label?: string }) {
    const { ink } = useArea();
    return (
        <View className="-mx-1 -mb-2.5 pt-2">
            {label === undefined ? null : (
                <Text
                    accessibilityRole="header"
                    className="text-caption font-sans-bold px-1 pb-2"
                    style={{ color: ink }}
                >
                    {label}
                </Text>
            )}
            <SettingsCard>{children}</SettingsCard>
        </View>
    );
}

/** A title and a lead on the page itself, for what the coloured top does not say. */
export function PageHeading({ body, title }: { body: string; title: string }) {
    return (
        <View className="gap-1 px-1 pb-3">
            <Text accessibilityRole="header" className="font-sans-bold text-foreground text-title">
                {title}
            </Text>
            <Text className="text-foreground text-subtitle">{body}</Text>
        </View>
    );
}

export function Note({ children, strong = false }: { children: string; strong?: boolean }) {
    return (
        <Text className={cn("px-1 pb-3", strong ? "text-foreground text-subtitle" : "text-muted text-footnote")}>
            {children}
        </Text>
    );
}

/** Words on a card that open nothing. */
export function CardText({ detail, title }: { detail?: string; title: string }) {
    return (
        <View className="border-separator border-t py-2.5">
            <Text className="text-foreground text-subtitle font-sans-semibold">{title}</Text>
            {detail === undefined ? null : <Text className="text-muted text-footnote">{detail}</Text>}
        </View>
    );
}

export function CenteredLink({
    destructive = false,
    disabled = false,
    label,
    onPress,
    web = false,
}: LinkAction & { disabled?: boolean }) {
    return (
        <Pressable
            accessibilityRole={web ? "link" : "button"}
            accessibilityState={{ disabled }}
            className={cn("items-center justify-center self-center px-3 active:opacity-60", disabled && "opacity-40")}
            disabled={disabled}
            onPress={onPress}
            style={{ minHeight: 44 }}
        >
            <Text
                className={cn(
                    "text-subtitle font-sans-semibold text-center",
                    destructive ? "text-danger" : ACTION_CLASS
                )}
            >
                {label}
            </Text>
        </Pressable>
    );
}

/** Sits on a card's title line, where a full-height target would push the card down. */
export function SectionLink({ disabled = false, label, onPress }: LinkAction & { disabled?: boolean }) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            className={cn("shrink active:opacity-60", disabled && "opacity-40")}
            disabled={disabled}
            hitSlop={14}
            onPress={onPress}
        >
            <Text className={cn("text-caption font-sans-semibold text-right", ACTION_CLASS)}>{label}</Text>
        </Pressable>
    );
}

/** Something to paste elsewhere. The whole row copies it. */
export function CopyRow({ label, value }: { label: string; value: string }) {
    const t = useTranslation();
    const haptics = useHaptics();
    const timers = useTimers();
    const largeText = useAccessibilityTextSize();
    const [copied, setCopied] = useState(false);
    const reset = useRef<(() => void) | null>(null);
    return (
        <Pressable
            accessibilityHint={t("common.copy")}
            accessibilityLabel={copied ? t("common.copied") : `${label}, ${value}`}
            accessibilityRole="button"
            className={cn(
                "border-separator border-t py-2.5 active:opacity-60",
                largeText ? "items-start gap-1" : "flex-row flex-wrap content-center items-center gap-x-3"
            )}
            onPress={() => {
                Clipboard.setString(value);
                haptics("success");
                reset.current?.();
                setCopied(true);
                reset.current = timers.after(COPIED_MS, () => setCopied(false));
            }}
            style={{ minHeight: 56 }}
        >
            <Text className={cn("text-foreground text-subtitle", !largeText && "shrink grow")}>{value}</Text>
            <Text className={cn("text-caption font-sans-semibold", copied ? "text-income" : ACTION_CLASS)}>
                {t(copied ? "common.copied" : "common.copy")}
            </Text>
        </Pressable>
    );
}

export function CopyCard({
    accessory,
    footer,
    label,
    value,
}: {
    accessory?: ReactNode;
    footer?: string;
    label: string;
    value: string;
}) {
    return (
        <SettingsCard accessory={accessory} footer={footer} title={label}>
            <CopyRow label={label} value={value} />
        </SettingsCard>
    );
}

export function useGetHelp() {
    const t = useTranslation();
    return {
        label: t("settings.bankEmails.getHelp"),
        onPress: () => emailSupport(t("settings.bankEmails.helpSubject")),
    };
}
