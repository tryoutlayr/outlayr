import { FirstStep } from "@/components/first-step";
import type { DebtsScreenOverview } from "@/data/debts";
import type { TranslatableKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { installmentRows } from "@/screens/accounts/installment-rows";

type MoneyToolKind = "goals" | "debts" | "installments";

const COPY = {
    debts: {
        action: "debts.add.prompt",
        art: "Rent",
        body: "debts.firstStep.body",
        title: "debts.firstStep.title",
    },
    goals: {
        action: "goals.add",
        art: "Gifts",
        body: "goals.firstStep.body",
        title: "goals.firstStep.title",
    },
    installments: {
        action: "accounts.add.installments",
        art: "Shopping",
        body: "installments.firstStep.body",
        title: "installments.firstStep.title",
    },
} as const satisfies Record<
    MoneyToolKind,
    { action: TranslatableKey; art: "Gifts" | "Rent" | "Shopping"; body: TranslatableKey; title: TranslatableKey }
>;

export function MoneyToolEmpty({ kind, onPress }: { kind: MoneyToolKind; onPress: () => void }) {
    const t = useTranslation();
    const copy = COPY[kind];

    return (
        <FirstStep action={t(copy.action)} art={copy.art} body={t(copy.body)} onPress={onPress} title={t(copy.title)} />
    );
}

export function isDebtsEmpty(debts: DebtsScreenOverview, pushedCount: number): boolean {
    return (
        debts.owedToYou.length === 0 &&
        debts.youOwe.length === 0 &&
        debts.settled.length === 0 &&
        debts.installments.size === 0 &&
        pushedCount === 0
    );
}

export function isInstallmentsEmpty(debts: DebtsScreenOverview): boolean {
    return installmentRows(debts).length === 0;
}
