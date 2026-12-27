import type { InstallmentPosition } from "@outlayr/money/installments-by-month";
import { useIntlayer } from "react-intlayer";

export function useInstallmentLabel() {
    const { row } = useIntlayer("dashboard-installments");
    return (installment: InstallmentPosition) =>
        row.installment({ count: installment.of, index: installment.sequence }).value;
}
