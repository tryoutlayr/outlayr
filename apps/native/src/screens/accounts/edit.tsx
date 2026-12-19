import { Stack } from "expo-router";
import { useState } from "react";

import AccountEditor from "@/components/account-editor";
import { CloseToolbar } from "@/components/close-toolbar";
import { useDatabase } from "@/contexts/local-data-context";
import { getAccountById } from "@/data/accounts-core";
import { useTranslation } from "@/i18n/context";

/** The Delete button belongs to the editor: it is the tree that can show a failed delete. */
export function AccountEdit({ id }: { id: string }) {
    const db = useDatabase();
    const t = useTranslation();
    const [account] = useState(() => getAccountById(db, id));
    const isLoan = account !== null && account.loanTermMonths !== null;

    return (
        <>
            <Stack.Screen.Title>{t(isLoan ? "loans.action.edit" : "accounts.nav.edit")}</Stack.Screen.Title>

            <CloseToolbar placement="left" />

            <AccountEditor id={id} mode="edit" />
        </>
    );
}
