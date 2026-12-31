import Add01Icon from "@hugeicons-pro/core-stroke-rounded/Add01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useRouter } from "expo-router";
import { Button } from "panelui-native/components/button";
import { Pressable, View } from "react-native";

import { ContentSheet } from "@/components/content-sheet";
import { Text } from "@/components/text";
import type { CalculatorProfile } from "@/data/calculator-profiles";
import { paymentCurrency, paymentFields } from "@/domain/calculator-share";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { ChoiceRow } from "./choice-row";
import { calculatorSession, useCalculatorSession } from "./session-store";
import { useShareContent } from "./share-content";

export function CalculatorPaymentScreen() {
    const t = useTranslation();
    const router = useRouter();
    const { intent, noticeSeen, profiles, profilesFailed, selectedId } = useCalculatorSession();
    const content = useShareContent();
    const requesting = intent === "request";

    const select = (id: string | null) => {
        const profile = profiles?.find((item) => item.id === id);
        if (profile && paymentFields(profile) === null) {
            router.push({ pathname: "/calculator/profile", params: { id: profile.id } });
            return;
        }
        calculatorSession.select(profile ?? null);
    };

    return (
        <ContentSheet closePlacement="right" title={t("calculator.payment.title")}>
            <DetailsStep
                amountLine={content.unavailable ? "" : content.amountLine}
                error={content.unavailable}
                failed={profilesFailed}
                noticeSeen={noticeSeen}
                onContinue={() => {
                    if (requesting) {
                        router.push("/calculator/request");
                        return;
                    }
                    router.back();
                }}
                onNew={() => router.push("/calculator/profile")}
                onNoticeSeen={calculatorSession.dismissNotice}
                onSelect={select}
                profiles={profiles ?? []}
                requesting={requesting}
                selectedId={selectedId}
            />
        </ContentSheet>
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
