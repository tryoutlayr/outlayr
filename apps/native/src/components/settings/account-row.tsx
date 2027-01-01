import { LinkRow } from "@/components/list/list-row";
import { accountLabel, accountRowValue } from "@/domain/account";
import type { AccountState } from "@/domain/account";
import { useTranslation } from "@/i18n/context";
import { authClient, useAuthClientSession } from "@/lib/auth-client";
import { useAuthSession } from "@/lib/auth-session";
import { usePageRouter } from "@/navigation/page-router";

export function AccountRow() {
    if (authClient === null) {
        return <AccountStateRow state={{ kind: "signed-out" }} />;
    }
    return <SessionRow />;
}

function SessionRow() {
    const { data: session, isPending } = useAuthClientSession();
    const { accountId } = useAuthSession();

    if (session && accountId !== null) {
        return <AccountStateRow state={{ kind: "signed-in", user: session.user }} />;
    }
    return <AccountStateRow state={{ kind: isPending ? "pending" : "signed-out" }} />;
}

export function AccountStateRow({ state }: { state: AccountState }) {
    const router = usePageRouter();
    const t = useTranslation();
    const open = () => router.push("/settings/account");
    if (state.kind === "signed-in") {
        const name = accountLabel(state.user, t);
        const email = state.user?.email ?? undefined;
        return (
            <LinkRow
                detail={email === name ? undefined : email}
                icon="UserCircle"
                onPress={open}
                tint="teal"
                title={name}
            />
        );
    }
    return (
        <LinkRow
            icon="UserCircle"
            onPress={open}
            tint="teal"
            title={t("settings.account.rowTitle")}
            value={accountRowValue(state, t)}
        />
    );
}
