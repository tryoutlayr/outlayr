import { createFileRoute } from "@tanstack/react-router";

import { BankEmails } from "@/components/dashboard/settings/bank-emails/page";
import { bankEmailSearch } from "@/components/dashboard/settings/bank-emails/views";
import { warmBankEmailState } from "@/lib/account-state";
import { pageHead } from "@/lib/route-title";

export const Route = createFileRoute("/_account/_app/settings/connections_/bank-emails")({
    head: pageHead("settingsBankEmails"),
    component: Page,
    // The Settings parent loader does not rerun between its children, so the leaf warms its own queries.
    loader: ({ context }) => warmBankEmailState(context.queryClient),
    validateSearch: bankEmailSearch,
});

function Page() {
    const { id, view } = Route.useSearch();
    return <BankEmails id={id} view={view} />;
}
