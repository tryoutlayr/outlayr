import { useLocalSearchParams } from "expo-router";

import { LoanScheduleScreen } from "@/screens/loans/schedule";

export default function LoanScheduleRoute() {
    const { accountId } = useLocalSearchParams<{ accountId: string }>();

    return <LoanScheduleScreen id={accountId} />;
}
