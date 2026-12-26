import { FirstStep } from "@/components/first-step";
import { Text } from "@/components/text";
import { useTranslation } from "@/i18n/context";

export function InsightsEmpty({ title, onAddTransaction }: { title?: string; onAddTransaction: () => void }) {
    const t = useTranslation();
    return (
        <FirstStep
            art="Groceries"
            heading={
                title ? (
                    <Text
                        accessibilityRole="header"
                        className="font-sans-bold text-foreground pt-2 text-[34px] leading-[41px] tracking-tight"
                    >
                        {title}
                    </Text>
                ) : null
            }
            title={t("insights.empty.heading")}
            body={t("insights.empty.body")}
            action={t("insights.empty.cta")}
            onPress={onAddTransaction}
        />
    );
}
