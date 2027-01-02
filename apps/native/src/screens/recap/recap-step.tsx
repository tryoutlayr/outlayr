import { use } from "react";

import { AmountsHiddenContext } from "@/components/amount-text";
import { OriStep } from "@/components/ori-step";
import type { CategoryMover } from "@/domain/insights";
import { formatAmount, maskedAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";

interface RecapStepProps {
    currency: string;
    /** What the month's overall budget had left, or null without one. */
    left: number | null;
    month: string;
    /** Largest first, already without the changes too small to mention. */
    movers: readonly CategoryMover[];
}

export function RecapStep({ currency, left, month, movers }: RecapStepProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const hidden = use(AmountsHiddenContext);

    if (left === null || left === 0) {
        return null;
    }

    const over = left < 0;
    const money = (amount: number) =>
        hidden ? maskedAmount(currency) : formatAmount(Math.abs(amount), currency, false, language);
    const ended = t(over ? "insights.recap.endedOver" : "insights.recap.endedUnder", { amount: money(left), month });
    const mover = movers.find(({ delta }) => (over ? delta > 0 : delta < 0));
    const next = mover
        ? t(over ? "insights.recap.moverMore" : "insights.recap.moverLess", {
              amount: over ? `+${money(mover.delta)}` : money(mover.delta),
              category: mover.name,
          })
        : null;

    return (
        <OriStep
            className="pt-7 pb-2"
            pose={over ? "point" : "happy"}
            sentence={next === null ? ended : `${ended} ${next}`}
        />
    );
}
