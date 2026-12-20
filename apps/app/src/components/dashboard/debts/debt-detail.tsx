import { DebtFlowsProvider } from "./debt-flows";
import { DebtsPersonPage } from "./person-page";

export function DebtDetail({ accountId }: { accountId: string }) {
    return (
        <DebtFlowsProvider>
            <DebtsPersonPage accountId={accountId} />
        </DebtFlowsProvider>
    );
}
