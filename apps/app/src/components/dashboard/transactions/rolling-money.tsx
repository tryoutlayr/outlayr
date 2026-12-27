import { SwapText } from "@/components/ui/swap-text";
import { useDisplayFormat } from "@/lib/ledger-settings";

interface RollingMoneyProps {
    currency: string;
    sign?: "always" | "auto";
    value: number;
}

/** A money figure that dissolves into its next value. Rolling digits would pass through amounts that are not true. */
export function RollingMoney({ currency, sign = "auto", value }: RollingMoneyProps) {
    const { money } = useDisplayFormat();
    const text = money(value, currency, sign);
    return <SwapText swapKey={text}>{text}</SwapText>;
}
