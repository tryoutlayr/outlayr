import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { Button } from "panelui-native/components/button";
import type { Ref } from "react";
import { View } from "react-native";

import { PresentedSheet, usePresentedSheet } from "@/components/presented-sheet";
import { SheetTitleBar } from "@/components/sheet-title-bar";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import type { CardPaymentSuggestionView } from "@/domain/card-payments";
import { formatSentenceDate } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";

interface CardPaymentSheetProps {
    busy: boolean;
    changed: boolean;
    from: string;
    onClose: () => void;
    onConfirm: () => void;
    onDismiss: () => void;
    ref?: Ref<BottomSheetModal>;
    suggestion: CardPaymentSuggestionView | null;
    to: string;
}

export function CardPaymentSheet({
    busy,
    changed,
    from,
    onClose,
    onConfirm,
    onDismiss,
    ref,
    suggestion,
    to,
}: CardPaymentSheetProps) {
    const { presentation, sheet } = usePresentedSheet();

    return (
        <PresentedSheet {...sheet} ref={ref}>
            {suggestion === null ? null : (
                <CardPaymentBody
                    busy={busy}
                    changed={changed}
                    from={from}
                    key={presentation}
                    onClose={onClose}
                    onConfirm={onConfirm}
                    onDismiss={onDismiss}
                    suggestion={suggestion}
                    to={to}
                />
            )}
        </PresentedSheet>
    );
}

interface CardPaymentBodyProps {
    busy: boolean;
    changed: boolean;
    from: string;
    onClose: () => void;
    onConfirm: () => void;
    onDismiss: () => void;
    suggestion: CardPaymentSuggestionView;
    to: string;
}

function CardPaymentBody({ busy, changed, from, onClose, onConfirm, onDismiss, suggestion, to }: CardPaymentBodyProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const amount = formatAmount(suggestion.inflow.amount, suggestion.currency, showCents, language);
    const date = formatSentenceDate(new Date(suggestion.outflow.date), language);

    return (
        <View>
            <SheetTitleBar onClose={onClose} title={amount} />
            <View className="gap-4 px-5 pt-2">
                <Text className="text-muted text-body leading-snug">
                    {t("accounts.payment.body", { amount, date, from, to })}
                </Text>
                {changed ? (
                    <Text accessibilityRole="alert" className="text-warning-foreground text-body leading-snug">
                        {t("accounts.payment.changed")}
                    </Text>
                ) : null}
                <Button
                    className="rounded-full"
                    disabled={busy}
                    fullWidth
                    onPress={onConfirm}
                    size="lg"
                    variant="primary"
                >
                    {t("accounts.payment.action")}
                </Button>
                <Button
                    className="rounded-full"
                    disabled={busy}
                    fullWidth
                    onPress={onDismiss}
                    size="lg"
                    variant="secondary"
                >
                    {t("accounts.payment.dismiss")}
                </Button>
            </View>
        </View>
    );
}
