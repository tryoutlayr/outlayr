import Copy01Icon from "@hugeicons-pro/core-stroke-rounded/Copy01Icon";
import Edit02Icon from "@hugeicons-pro/core-stroke-rounded/Edit02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useRouter } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useState } from "react";
import { Clipboard, Pressable, Share, View } from "react-native";

import { Text } from "@/components/text";
import type { CalculatorProfile } from "@/data/calculator-profiles";
import { calculatorCardLayout } from "@/domain/calculator-card";
import { PAGO_MOVIL, paymentFields } from "@/domain/calculator-share";
import type { CalculatorShareFormat } from "@/domain/calculator-share";
import { useTranslation } from "@/i18n/context";
import { expectHandoff } from "@/lib/app-handoff";
import { shareImage } from "@/lib/calculator-image";
import { useTimers } from "@/lib/lifecycle";
import { useColors } from "@/theme/use-colors";

import { ChoiceRow } from "./choice-row";
import { calculatorSession, useCalculatorSession } from "./session-store";
import { useShareContent } from "./share-content";
import { ShareFormat } from "./share-format";

/** `editing` is the request preview: its Edit row opens the profile, and the card is the one the recipient reads. */
export function SharePane({ editing }: { editing: boolean }) {
    const t = useTranslation();
    const router = useRouter();
    const { mode, rateLine } = useCalculatorSession();
    const content = useShareContent();
    const timers = useTimers();
    const [busy, setBusy] = useState(false);
    const [copied, setCopied] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const copy = () => {
        if (content.text === null) {
            return;
        }
        Clipboard.setString(content.text);
        setCopied(true);
        timers.after(2000, () => setCopied(false));
    };

    const share = async () => {
        if (content.text === null) {
            return;
        }
        const shareAsText = mode !== "image" || content.selected?.method === PAGO_MOVIL;
        setBusy(true);
        setError(null);
        try {
            if (shareAsText) {
                expectHandoff();
                await Share.share({ message: content.text });
            } else {
                const layout = calculatorCardLayout({
                    amountLine: content.amountLine,
                    conversionLine: content.conversionLine,
                    heading: content.heading,
                    profile: content.selected,
                    rateLine,
                });
                await shareImage(layout, t("calculator.action.share"));
            }
        } catch {
            setError(t("calculator.share.failed"));
        }
        setBusy(false);
    };

    const edit = () => {
        if (content.selected === null) {
            return;
        }
        router.push({ pathname: "/calculator/profile", params: { from: "request", id: content.selected.id } });
    };

    return (
        <ShareStep
            amountLine={content.amountLine}
            conversionLine={content.conversionLine}
            copied={copied}
            disabled={content.text === null}
            error={content.unavailable ?? error}
            mode={mode}
            onCopy={copy}
            onEdit={editing ? edit : undefined}
            onMode={(next) => {
                calculatorSession.setMode(next);
                setCopied(false);
                setError(null);
            }}
            onOpenDetails={() => router.push("/calculator/payment")}
            onSelectAmount={() => calculatorSession.select(null)}
            onShare={() => {
                void share();
            }}
            profile={content.selected}
            rateLine={rateLine}
            sharing={busy}
        />
    );
}

function AmountPreview({
    amountLine,
    conversionLine,
    rateLine,
}: {
    amountLine: string;
    conversionLine: string;
    rateLine: string;
}) {
    return (
        <View className="gap-1">
            <Text
                adjustsFontSizeToFit
                className="text-foreground font-sans-semibold text-title tabular-nums"
                numberOfLines={1}
            >
                {amountLine}
            </Text>
            <Text className="text-muted text-caption">{conversionLine}</Text>
            <Text className="text-muted text-caption">{rateLine}</Text>
        </View>
    );
}

function ProfileDetails({ profile }: { profile: CalculatorProfile }) {
    return (
        <View className="gap-2 pt-1">
            <Text className="text-foreground font-sans-semibold text-callout">{profile.method}</Text>
            {paymentFields(profile)?.map((field, index) => (
                <View className="flex-row items-baseline justify-between gap-4" key={`detail-${index}`}>
                    <Text className="text-muted text-caption max-w-[42%]">{field.label}</Text>
                    <Text className="text-foreground text-callout flex-1 text-right" selectable>
                        {field.value}
                    </Text>
                </View>
            ))}
        </View>
    );
}

function ShareStep({
    amountLine,
    conversionLine,
    copied,
    disabled,
    error,
    mode,
    onCopy,
    onEdit,
    onMode,
    onOpenDetails,
    onSelectAmount,
    onShare,
    profile,
    rateLine,
    sharing,
}: {
    amountLine: string;
    conversionLine: string;
    copied: boolean;
    disabled: boolean;
    error: string | null;
    mode: CalculatorShareFormat;
    onCopy: () => void;
    onEdit: (() => void) | undefined;
    onMode: (mode: CalculatorShareFormat) => void;
    onOpenDetails: () => void;
    onSelectAmount: () => void;
    onShare: () => void;
    profile: CalculatorProfile | null;
    rateLine: string;
    sharing: boolean;
}) {
    const t = useTranslation();
    const colors = useColors();
    return (
        <View className="gap-4">
            {profile?.method === PAGO_MOVIL ? null : (
                <ShareFormat mode={mode} onMode={onMode} allowDetails={profile !== null} />
            )}
            {profile || !disabled ? (
                <View className="bg-surface gap-2 rounded-2xl p-4">
                    {amountLine !== "" && !disabled ? (
                        <AmountPreview amountLine={amountLine} conversionLine={conversionLine} rateLine={rateLine} />
                    ) : null}
                    {profile === null ? null : <ProfileDetails profile={profile} />}
                </View>
            ) : null}

            {onEdit ? (
                <Pressable
                    accessibilityRole="button"
                    className="flex-row items-center gap-1.5 self-start py-1 active:opacity-60"
                    onPress={onEdit}
                >
                    <HugeiconsIcon color={colors.tint} icon={Edit02Icon} size={18} />
                    <Text className="text-tint font-sans-medium text-callout">{t("common.edit")}</Text>
                </Pressable>
            ) : (
                <View className="bg-surface overflow-hidden rounded-2xl">
                    <ChoiceRow
                        checked={profile === null}
                        label={t("calculator.share.amountOnly")}
                        onPress={onSelectAmount}
                        suffix={t("calculator.payment.noDetails")}
                    />
                    <ChoiceRow
                        checked={profile !== null}
                        label={
                            profile === null ? t("calculator.share.withDetails") : t("calculator.share.changeDetails")
                        }
                        onPress={onOpenDetails}
                        suffix={profile === null ? t("calculator.share.detailsHint") : profile.name}
                    />
                </View>
            )}

            {error === null ? null : <Text className="text-danger text-callout font-sans">{error}</Text>}

            <View className="flex-row gap-3">
                <Button
                    className="flex-1 rounded-full"
                    disabled={disabled}
                    onPress={onCopy}
                    size="lg"
                    startContent={<HugeiconsIcon color={colors.foreground} icon={Copy01Icon} size={18} />}
                    variant="secondary"
                >
                    {copied ? t("calculator.share.copied") : t("calculator.share.copyText")}
                </Button>
                <Button
                    className="flex-1 rounded-full"
                    disabled={disabled || sharing}
                    onPress={onShare}
                    size="lg"
                    variant="primary"
                >
                    {t(onEdit && mode !== "details" ? "calculator.request.share" : "calculator.action.share")}
                </Button>
            </View>
        </View>
    );
}
