import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { toast } from "@/components/ui/toast";
import { bankEmailQuery } from "@/lib/account-state";
import { chooseAiConsent, useAnyAiConsent } from "@/lib/ai-consent";
import { withdrawBankEmails } from "@/lib/bank-email-consent";
import { settleJob } from "@/lib/settle";

const TOAST = "bank-emails-withdraw";
const NOTHING_ON = new Set(["notPro", "off", "unavailable"]);

export function useAiConsentSwitch() {
    const { ended, withdraw } = useIntlayer("dashboard-bank-emails");
    const { frame } = useIntlayer("dashboard-settings");
    const setup = useQuery(bankEmailQuery).data;
    const local = useAnyAiConsent();
    const [withdrawing, setWithdrawing] = useState(false);
    const allowed = setup?.kind === "on" && setup.paused !== "consent";
    const stopped = () => toast.success(ended.heading.value, { duration: 4000, id: TOAST });
    const stop = () => {
        toast.dismiss(TOAST);
        setWithdrawing(true);
        void settleJob(
            async () => {
                await withdrawBankEmails(stopped);
                if (allowed) {
                    stopped();
                }
            },
            {
                done: () => setWithdrawing(false),
                failed: () => {
                    if (setup === undefined || !NOTHING_ON.has(setup.kind)) {
                        toast.error(withdraw.failed.value, {
                            action: { label: frame.retry.value, onAction: stop },
                            duration: Infinity,
                            id: TOAST,
                        });
                    }
                },
            }
        );
    };
    return {
        choose: (granted: boolean) => {
            chooseAiConsent(granted);
            if (!granted) {
                stop();
            }
        },
        hint: allowed ? withdraw.hint : null,
        // On while bank emails may be read from any device, so turning it off here always stops them.
        on: local || (allowed && !withdrawing),
    };
}
