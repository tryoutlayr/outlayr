import { Alert } from "react-native";

import { useBankEmailSetup } from "@/hooks/use-bank-emails";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { SILENT } from "@/state/atom-command";
import { withdrawBankEmailConsentCommand } from "@/state/bank-email-commands";
import { useAtomAction } from "@/state/use-atom-action";

/**
 * Bank emails run on a permission the account holds, given on any device, so the AI switch here has to show it and
 * withdrawing has to reach the server. Offline nobody knows whether they are on: it still tries, and says so.
 */
export function useBankEmailConsent() {
    const t = useTranslation();
    const { accountId } = useAuthSession();
    const setup = useBankEmailSetup();
    const given = setup.kind === "on" && setup.paused !== "consent";
    const maybeGiven = given || ["creating", "error", "full", "late", "loading", "signedOut"].includes(setup.kind);

    const send = useAtomAction(
        withdrawBankEmailConsentCommand,
        {
            onFailure: () =>
                Alert.alert(
                    t(given ? "settings.bankEmails.withdrawn.stillOn" : "settings.bankEmails.withdrawn.maybeOn"),
                    t("settings.bankEmails.withdrawn.body"),
                    [
                        { style: "cancel", text: t("common.close") },
                        { onPress: () => withdraw(), text: t("common.retry") },
                    ]
                ),
        },
        SILENT
    );
    function withdraw() {
        if (accountId !== null && maybeGiven) {
            send(accountId);
        }
    }
    return { given, withdraw };
}
