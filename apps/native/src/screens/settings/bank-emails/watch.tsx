import { Redirect, useRouter } from "expo-router";
import { View } from "react-native";

import { AmountsHiddenContext } from "@/components/amount-text";
import { SettingsSection } from "@/components/list/list-row";
import { Text } from "@/components/text";
import { useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { firstAutomatic } from "@/domain/bank-email";
import type { BankEmailMessage, BankEmailOn } from "@/domain/bank-email";
import { isWatching, RECOGNIZED_BANKS } from "@/domain/bank-email-guide";
import type { BankEmailGuide } from "@/domain/bank-email-guide";
import { useBankEmailSetup, useBankMail } from "@/hooks/use-bank-emails";
import { useTranslation } from "@/i18n/context";

import { useGuide } from "./guide-place";
import { MailItemRow, useMailItems } from "./mail-list";
import { BankNameMark, CopyField, LoadingStep, Note, StepHeading, StepScreen } from "./parts";

const HOME = "/settings/integrations/emails";

export function BankEmailWatch() {
    const db = useDatabase();
    const setup = useBankEmailSetup();
    const { finish, guide } = useGuide(db);
    const { recent, senders } = useBankMail();
    const hidden = useSetting("hideAmounts");
    if (setup.kind === "loading") {
        return <LoadingStep />;
    }
    if (setup.kind !== "on" || guide === null || !isWatching(guide)) {
        return <Redirect href={HOME} />;
    }
    const first = firstAutomatic(recent, senders, guide.at);
    return first === null ? (
        <Watching guide={guide} setup={setup} />
    ) : (
        <AmountsHiddenContext value={hidden}>
            <Works finish={finish} first={first} setup={setup} />
        </AmountsHiddenContext>
    );
}

function Watching({ guide, setup }: { guide: BankEmailGuide; setup: BankEmailOn }) {
    const t = useTranslation();
    const router = useRouter();
    const banks = RECOGNIZED_BANKS.filter((bank) => bank.domains.some((domain) => guide.senders.includes(domain)));
    return (
        <StepScreen
            action={{ label: t("common.done"), onPress: () => router.dismissTo(HOME) }}
            link={{
                label: t("settings.bankEmails.nothingArrived"),
                onPress: () => router.push("/settings/integrations/emails/trouble"),
            }}
        >
            <StepHeading
                body={t("settings.bankEmails.watching.body")}
                title={t("settings.bankEmails.watching.title")}
            />
            {banks.length > 0 ? (
                <SettingsSection title={t("settings.bankEmails.watching.for")}>
                    {banks.map((bank) => (
                        <View className="border-border flex-row items-center gap-3 border-b py-3" key={bank.name}>
                            <BankNameMark name={bank.name} />
                            <Text className="text-foreground text-body flex-1">{bank.name}</Text>
                        </View>
                    ))}
                </SettingsSection>
            ) : null}
            <Address setup={setup} />
            <Note className="pt-4">{t("settings.bankEmails.watching.saved")}</Note>
        </StepScreen>
    );
}

function Address({ setup }: { setup: BankEmailOn }) {
    const t = useTranslation();
    return (
        <SettingsSection title={t("settings.bankEmails.address")}>
            <View className="pt-3">
                <CopyField label={t("settings.bankEmails.address")} value={setup.address} />
            </View>
        </SettingsSection>
    );
}

function Works({ finish, first, setup }: { finish: () => void; first: BankEmailMessage; setup: BankEmailOn }) {
    const t = useTranslation();
    const router = useRouter();
    const db = useDatabase();
    const item = useMailItems(db).find((candidate) => candidate.kind === "entry" && candidate.row.id === first.entryId);
    const review = item?.kind === "entry" && item.row.unreviewed ? item.row.id : null;
    // The place is cleared last: without one this screen redirects home by itself.
    const leave = (start: string | null) => {
        router.dismissTo(HOME);
        if (start !== null) {
            router.push({ params: { start }, pathname: "/settings/integrations/emails/review" });
        }
        finish();
    };
    const manage = { label: t("settings.bankEmails.works.manage"), onPress: () => leave(null) };
    return (
        <StepScreen
            action={
                review === null
                    ? manage
                    : {
                          label: t("settings.bankEmails.works.review"),
                          onPress: () => leave(review),
                      }
            }
            link={review === null ? undefined : manage}
        >
            <StepHeading
                body={t(review === null ? "settings.bankEmails.works.arrived" : "settings.bankEmails.works.body")}
                title={t("settings.bankEmails.works.title")}
            />
            {item === undefined ? null : (
                <SettingsSection
                    title={t(review === null ? "settings.bankEmails.recent" : "settings.bankEmails.toReview")}
                >
                    <MailItemRow db={db} item={item} />
                </SettingsSection>
            )}
            <Address setup={setup} />
            <Note className="pt-4">{t("settings.bankEmails.works.note")}</Note>
        </StepScreen>
    );
}
