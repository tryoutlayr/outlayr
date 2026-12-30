import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";

import { SettingsSection, ToggleRow } from "@/components/list/list-row";
import { useDatabase } from "@/contexts/local-data-context";
import type { MailService, RecognizedBank } from "@/domain/bank-email-guide";
import { useTranslation } from "@/i18n/context";

import { withAddress } from "./gate";
import { useBankChoices, useGuide } from "./guide-place";
import { BankNameMark, MAIL_NAMES, Note, StepHeading, StepScreen } from "./parts";

export function serviceOf(param: string | undefined): MailService {
    return param === "outlook" ? "outlook" : "gmail";
}

export const BankEmailSenders = withAddress(() => {
    const t = useTranslation();
    const router = useRouter();
    const db = useDatabase();
    const service = serviceOf(useLocalSearchParams<{ service?: string }>().service);
    const { guide, reach } = useGuide();
    const { banks, held } = useBankChoices(db);
    const [picked, setPicked] = useState<ReadonlySet<string>>(
        () => new Set(guide !== null && guide.senders.length > 0 ? guide.senders : held)
    );
    const senders = banks.flatMap((bank) => bank.domains.filter((domain) => picked.has(domain)));
    const toggle = (bank: RecognizedBank, on: boolean) => {
        const next = new Set(picked);
        for (const domain of bank.domains) {
            if (on) {
                next.add(domain);
            } else {
                next.delete(domain);
            }
        }
        setPicked(next);
    };
    const name = MAIL_NAMES[service];
    return (
        <StepScreen
            action={{
                disabled: senders.length === 0,
                label: t("settings.bankEmails.senders.start", { service: name }),
                onPress: () => {
                    reach(service, 1, senders);
                    router.push({ params: { service, step: "1" }, pathname: "/settings/integrations/emails/guide" });
                },
            }}
            link={{
                label: t("settings.bankEmails.onComputer"),
                onPress: () => {
                    reach(service, 0, senders);
                    router.push("/settings/integrations/emails/computer");
                },
            }}
        >
            <StepHeading
                body={t("settings.bankEmails.senders.body", { service: name })}
                title={t("settings.bankEmails.senders.title")}
            />
            <SettingsSection title={t("settings.bankEmails.senders.section")}>
                {banks.map((bank) => (
                    <ToggleRow
                        detail={bank.domains.join(", ")}
                        key={bank.name}
                        leading={<BankNameMark name={bank.name} />}
                        onValueChange={(on) => toggle(bank, on)}
                        title={bank.name}
                        value={bank.domains.some((domain) => picked.has(domain))}
                    />
                ))}
            </SettingsSection>
            <Note className="pt-4">{t("settings.bankEmails.senders.missing")}</Note>
        </StepScreen>
    );
});
