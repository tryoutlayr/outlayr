import { BottomSheetModal, BottomSheetScrollView } from "@expo/ui/community/bottom-sheet";
import Add01Icon from "@hugeicons-pro/core-stroke-rounded/Add01Icon";
import Copy01Icon from "@hugeicons-pro/core-stroke-rounded/Copy01Icon";
import Edit02Icon from "@hugeicons-pro/core-stroke-rounded/Edit02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Button } from "panelui-native/components/button";
import { useState } from "react";
import type { Ref } from "react";
import { Alert, Clipboard, Platform, Pressable, Share, View } from "react-native";

import { AppSymbol } from "@/components/app-symbol";
import { SheetGestureRoot } from "@/components/sheet-gesture-root";
import { SheetTitleBar } from "@/components/sheet-title-bar";
import { Text } from "@/components/text";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import type { CalculatorProfile } from "@/data/calculator-profiles";
import type { CalculatorRateQuote } from "@/domain/calculator";
import { calculatorCardLayout } from "@/domain/calculator-card";
import {
    amountOnlyShareText,
    defaultShareFormat,
    paymentCurrency,
    PAGO_MOVIL,
    paymentFields,
    paymentRequestShareText,
    shareAmountIssue,
    shareAmounts,
} from "@/domain/calculator-share";
import type { CalculatorShareFormat, SharePair } from "@/domain/calculator-share";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { expectHandoff } from "@/lib/app-handoff";
import { shareImage } from "@/lib/calculator-image";
import { useTimers } from "@/lib/lifecycle";
import { useColors } from "@/theme/use-colors";

import { calculatorAmountText, conversionLine as formatConversion } from "./format";
import { ProfileEditor } from "./profile-editor";
import { ShareFormat } from "./share-format";

export interface CalculatorActionStart {
    intent: "request" | "share";
    step: "details" | "share";
}

interface ActionsSheetProps {
    pair: SharePair;
    quote: CalculatorRateQuote | null;
    noticeSeen: boolean;
    onClose: () => void;
    onDeleteProfile: (id: string) => Promise<void>;
    onNoticeSeen: () => void;
    onSaveProfile: (profile: CalculatorProfile) => Promise<void>;
    profiles: readonly CalculatorProfile[];
    profilesFailed: boolean;
    rateLine: string;
    ref?: Ref<BottomSheetModal>;
    session: number;
    start: CalculatorActionStart;
}

type Step = "details" | "editor" | "preview" | "share";

export function CalculatorActionsSheet({ ref, ...body }: ActionsSheetProps) {
    const colors = useColors();
    return (
        <BottomSheetModal
            backgroundStyle={{ backgroundColor: colors.background }}
            enableDynamicSizing={false}
            enablePanDownToClose
            ref={ref}
            snapPoints={Platform.OS === "ios" && body.start.step === "share" ? [510, "100%"] : ["100%"]}
        >
            <SheetGestureRoot fill>
                <View className="bg-background flex-1">
                    <ActionsSheetBody {...body} key={body.session} />
                </View>
            </SheetGestureRoot>
        </BottomSheetModal>
    );
}

function stepTitle(step: Step, editing: CalculatorProfile | null, t: TranslateFn): string {
    if (step === "share") {
        return t("calculator.action.share");
    }
    if (step === "details") {
        return t("calculator.payment.title");
    }
    if (step === "preview") {
        return t("calculator.request.title");
    }
    return editing === null ? t("calculator.payment.newProfile") : t("calculator.profile.edit");
}

function ActionsSheetBody({
    pair,
    quote,
    noticeSeen,
    onClose,
    onDeleteProfile,
    onNoticeSeen,
    onSaveProfile,
    profiles,
    profilesFailed,
    rateLine,
    start,
}: ActionsSheetProps) {
    const t = useTranslation();
    const sheetBottom = useSheetBottomPadding(28);
    const timers = useTimers();
    const [step, setStep] = useState<Step>(start.step);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [mode, setMode] = useState<CalculatorShareFormat>("text");
    const [editing, setEditing] = useState<CalculatorProfile | null>(null);
    const [saving, setSaving] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    const selected = selectedId === null ? null : (profiles.find((profile) => profile.id === selectedId) ?? null);
    const { language } = useLanguage();
    const amounts = shareAmounts(pair, selected);
    const currency = paymentCurrency(selected) ?? pair.bottom.code;
    const detailsOnly = mode === "details" && selected !== null;
    const issue = detailsOnly
        ? null
        : shareAmountIssue(amounts, quote !== null, selected !== null || start.intent === "request");
    const unavailable = issue === null ? null : t(`calculator.request.${issue}`, { code: currency });
    const amountLine =
        !amounts || detailsOnly ? "" : calculatorAmountText(amounts.payment.amount, amounts.payment.code, language);
    const conversionLine =
        !amounts || !quote || detailsOnly ? "" : formatConversion(t, language, { ...amounts.equivalent, rate: quote });
    const heading = selected === null ? t("calculator.share.amountTitle") : t("calculator.request.title");
    let text: string | null = null;
    if (unavailable === null) {
        text =
            selected === null
                ? amountOnlyShareText(amountLine, conversionLine)
                : paymentRequestShareText({ amountLine, conversionLine, heading, mode, profile: selected });
    }

    const select = (profile: CalculatorProfile | null) => {
        setSelectedId(profile?.id ?? null);
        setMode(defaultShareFormat(profile));
        setCopied(false);
        setError(null);
    };

    const title = step === "preview" && detailsOnly ? t("calculator.payment.title") : stepTitle(step, editing, t);
    let back: (() => void) | undefined;
    if (step === "editor" || step === "preview") {
        back = () => setStep("details");
    } else if (step === "details" && start.step === "share") {
        back = () => setStep("share");
    }

    const copy = () => {
        if (text === null) {
            return;
        }
        Clipboard.setString(text);
        setCopied(true);
        timers.after(2000, () => setCopied(false));
    };

    const share = async () => {
        if (text === null) {
            return;
        }
        const shareAsText = mode !== "image" || selected?.method === PAGO_MOVIL;
        setBusy(true);
        setError(null);
        try {
            if (shareAsText) {
                expectHandoff();
                await Share.share({ message: text });
            } else {
                const layout = calculatorCardLayout({
                    amountLine,
                    conversionLine,
                    heading,
                    profile: selected,
                    rateLine,
                });
                await shareImage(layout, t("calculator.action.share"));
            }
        } catch {
            setError(t("calculator.share.failed"));
        }
        setBusy(false);
    };

    const afterSelection = start.intent === "request" ? "preview" : "share";
    const save = async (profile: CalculatorProfile) => {
        setSaving(true);
        setError(null);
        try {
            await onSaveProfile(profile);
            select(profile);
            setStep(afterSelection);
        } catch {
            setError(t("calculator.payment.saveFailed"));
        }
        setSaving(false);
    };

    const removeConfirmed = async (profile: CalculatorProfile) => {
        setSaving(true);
        setError(null);
        try {
            await onDeleteProfile(profile.id);
            if (selectedId === profile.id) {
                select(null);
            }
            setStep("details");
        } catch {
            setError(t("calculator.payment.saveFailed"));
        }
        setSaving(false);
    };

    const remove = (profile: CalculatorProfile) => {
        Alert.alert(t("calculator.profile.deleteTitle"), t("calculator.profile.deleteBody"), [
            { style: "cancel", text: t("common.cancel") },
            {
                onPress: () => {
                    removeConfirmed(profile);
                },
                style: "destructive",
                text: t("calculator.profile.deleteAction"),
            },
        ]);
    };

    return (
        <View className="flex-1">
            <SheetTitleBar onBack={back} onClose={onClose} title={title} />
            <BottomSheetScrollView
                key={step}
                contentContainerStyle={{ paddingBottom: sheetBottom, paddingHorizontal: 20 }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                style={{ flex: 1 }}
            >
                {step === "share" || step === "preview" ? (
                    <ShareStep
                        amountLine={amountLine}
                        conversionLine={conversionLine}
                        copied={copied}
                        error={unavailable ?? error}
                        disabled={text === null}
                        mode={mode}
                        onCopy={copy}
                        onEdit={
                            step === "preview"
                                ? () => {
                                      setEditing(selected);
                                      setStep("editor");
                                  }
                                : undefined
                        }
                        onMode={(next) => {
                            setMode(next);
                            setCopied(false);
                            setError(null);
                        }}
                        onOpenDetails={() => setStep("details")}
                        onSelectAmount={() => select(null)}
                        onShare={share}
                        profile={selected}
                        rateLine={rateLine}
                        sharing={busy}
                    />
                ) : null}

                {step === "details" ? (
                    <DetailsStep
                        amountLine={unavailable ? "" : amountLine}
                        error={selected === null ? error : (unavailable ?? error)}
                        failed={profilesFailed}
                        noticeSeen={noticeSeen}
                        onContinue={() => setStep(afterSelection)}
                        requesting={start.intent === "request"}
                        onNew={() => {
                            setError(null);
                            setEditing(null);
                            setStep("editor");
                        }}
                        onNoticeSeen={onNoticeSeen}
                        onSelect={(id) => {
                            const profile = profiles.find((item) => item.id === id);
                            if (profile && paymentFields(profile) === null) {
                                setEditing(profile);
                                setStep("editor");
                                return;
                            }
                            select(profile ?? null);
                        }}
                        profiles={profiles}
                        selectedId={selectedId}
                    />
                ) : null}

                {step === "editor" ? (
                    <ProfileEditor
                        onCancel={() => setStep("details")}
                        onDelete={remove}
                        onSave={(profile) => save(profile)}
                        profile={editing}
                        saving={saving}
                        saveError={error}
                    />
                ) : null}
            </BottomSheetScrollView>
        </View>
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

function DetailsStep({
    amountLine,
    error,
    failed,
    noticeSeen,
    onContinue,
    onNew,
    onNoticeSeen,
    onSelect,
    profiles,
    requesting,
    selectedId,
}: {
    amountLine: string;
    error: string | null;
    failed: boolean;
    noticeSeen: boolean;
    onContinue: () => void;
    onNew: () => void;
    onNoticeSeen: () => void;
    onSelect: (id: string | null) => void;
    profiles: readonly CalculatorProfile[];
    requesting: boolean;
    selectedId: string | null;
}) {
    const t = useTranslation();
    const colors = useColors();
    return (
        <View className="gap-4">
            {noticeSeen ? null : (
                <View className="bg-surface gap-2 rounded-2xl p-4">
                    <Text className="text-foreground font-sans-semibold text-callout">
                        {t("calculator.payment.privacyTitle")}
                    </Text>
                    <Text className="text-muted text-caption">{t("calculator.payment.privacy")}</Text>
                    <Button className="self-start rounded-full" onPress={onNoticeSeen} size="sm" variant="secondary">
                        {t("calculator.payment.understood")}
                    </Button>
                </View>
            )}

            {amountLine ? (
                <View className="bg-surface rounded-2xl px-4 py-3">
                    <Text className="text-muted text-caption">{t("calculator.request.amount")}</Text>
                    <Text className="text-foreground font-sans-semibold text-headline tabular-nums">{amountLine}</Text>
                </View>
            ) : null}

            <Text className="text-muted text-callout font-sans">{t("calculator.payment.choose")}</Text>

            <View className="bg-surface overflow-hidden rounded-2xl">
                {requesting ? null : (
                    <ChoiceRow
                        checked={selectedId === null}
                        label={t("calculator.payment.amountOnly")}
                        onPress={() => onSelect(null)}
                        suffix={t("calculator.payment.noDetails")}
                    />
                )}
                {profiles.map((profile) => (
                    <ChoiceRow
                        checked={selectedId === profile.id}
                        key={profile.id}
                        label={profile.name}
                        onPress={() => onSelect(profile.id)}
                        suffix={[profile.method, paymentCurrency(profile), profile.fields[0]?.value]
                            .filter(Boolean)
                            .join(" · ")}
                        top
                    />
                ))}
                <Pressable
                    accessibilityRole="button"
                    className="border-border flex-row items-center gap-2 border-t px-4 py-3 active:opacity-60"
                    disabled={failed}
                    onPress={onNew}
                >
                    <HugeiconsIcon color={colors.tint} icon={Add01Icon} size={20} />
                    <Text className="text-tint font-sans-medium text-callout">
                        {t("calculator.payment.newProfile")}
                    </Text>
                </Pressable>
            </View>

            {failed ? (
                <Text className="text-danger text-callout font-sans">{t("calculator.payment.loadFailed")}</Text>
            ) : null}
            {error === null ? null : <Text className="text-danger text-callout font-sans">{error}</Text>}

            {profiles.length === 0 ? (
                <Text className="text-muted text-caption font-sans">{t("calculator.payment.empty")}</Text>
            ) : null}

            <Button
                className="rounded-full"
                disabled={requesting && selectedId === null}
                fullWidth
                onPress={onContinue}
                size="lg"
                variant="primary"
            >
                {t("common.continue")}
            </Button>
        </View>
    );
}

function ChoiceRow({
    checked,
    label,
    onPress,
    suffix,
    top,
}: {
    checked: boolean;
    label: string;
    onPress: () => void;
    suffix?: string;
    top?: boolean;
}) {
    const colors = useColors();
    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked }}
            className={[
                "flex-row items-center gap-3 px-4 py-3 active:opacity-60",
                top ? "border-border border-t" : "",
            ].join(" ")}
            onPress={onPress}
        >
            <AppSymbol
                name={checked ? "checkmark.circle.fill" : "circle"}
                size={21}
                tintColor={checked ? colors.tint : colors.muted}
            />
            <View className="flex-1">
                <Text className="text-foreground font-sans-medium text-body">{label}</Text>
                {suffix ? <Text className="text-muted text-caption">{suffix}</Text> : null}
            </View>
        </Pressable>
    );
}
