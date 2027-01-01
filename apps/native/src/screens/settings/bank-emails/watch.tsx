import { Redirect } from "expo-router";

import { AmountsHiddenContext } from "@/components/amount-text";
import { LinkRow } from "@/components/list/list-row";
import { AreaPicture } from "@/components/settings/area-header";
import { SettingsCard } from "@/components/settings/settings-card";
import { useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { firstAutomatic, senderName } from "@/domain/bank-email";
import type { BankEmailMessage, BankEmailOn } from "@/domain/bank-email";
import { isWatching, RECOGNIZED_BANKS } from "@/domain/bank-email-guide";
import type { BankEmailGuide } from "@/domain/bank-email-guide";
import { useBankMail } from "@/hooks/use-bank-emails";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { withAddress } from "./gate";
import { useGuide } from "./guide-place";
import { MailList, reviewStart, useMailItems } from "./mail-list";
import { banksArt, BankTile, CopyCard, Note, StepScreen } from "./parts";

const HOME = "/settings/integrations/emails";

export const BankEmailWatch = withAddress(({ setup }) => {
    const { finish, guide } = useGuide();
    const { recent } = useBankMail();
    const hidden = useSetting("hideAmounts");
    if (guide === null || !isWatching(guide)) {
        return <Redirect href={HOME} />;
    }
    const first = firstAutomatic(recent, guide);
    return first === null ? (
        <Watching guide={guide} setup={setup} />
    ) : (
        <AmountsHiddenContext value={hidden}>
            <Works finish={finish} first={first} setup={setup} />
        </AmountsHiddenContext>
    );
});

function Watching({ guide, setup }: { guide: BankEmailGuide; setup: BankEmailOn }) {
    const t = useTranslation();
    const router = usePageRouter();
    const banks = RECOGNIZED_BANKS.filter((bank) => bank.domains.some((domain) => guide.senders.includes(domain)));
    return (
        <StepScreen
            action={{ label: t("common.done"), onPress: () => router.dismissTo(HOME) }}
            header={
                <AreaPicture
                    art={banksArt(banks.map((bank) => bank.name))}
                    caption={t("settings.bankEmails.watching.body")}
                    title={t("settings.bankEmails.watching.title")}
                />
            }
            link={{
                label: t("settings.bankEmails.nothingArrived"),
                onPress: () => router.push("/settings/integrations/emails/trouble"),
            }}
            title={t("settings.bankEmails.nav.forwarding")}
        >
            {banks.length > 0 ? (
                <SettingsCard title={t("settings.bankEmails.watching.for")}>
                    {banks.map((bank) => (
                        <LinkRow
                            detail={bank.domains.filter((domain) => guide.senders.includes(domain)).join(", ")}
                            key={bank.name}
                            leading={<BankTile name={bank.name} />}
                            title={bank.name}
                        />
                    ))}
                </SettingsCard>
            ) : null}
            <Note>{t("settings.bankEmails.watching.saved")}</Note>
            <CopyCard label={t("settings.bankEmails.address")} value={setup.address} />
        </StepScreen>
    );
}

function Works({ finish, first, setup }: { finish: () => void; first: BankEmailMessage; setup: BankEmailOn }) {
    const t = useTranslation();
    const router = usePageRouter();
    const db = useDatabase();
    const item = useMailItems(db).find(
        (candidate) =>
            (candidate.kind === "entry" || candidate.kind === "question") && candidate.row?.id === first.entryId
    );
    const review = item === undefined ? null : reviewStart(item);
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
            header={
                <AreaPicture
                    art={banksArt(first.sender === null ? [] : [senderName(first.sender)])}
                    caption={t(
                        review === null ? "settings.bankEmails.works.arrived" : "settings.bankEmails.works.body"
                    )}
                    title={t("settings.bankEmails.works.title")}
                />
            }
            link={review === null ? undefined : manage}
            title={t("settings.bankEmails.nav.forwarding")}
        >
            {item === undefined ? null : (
                <SettingsCard
                    title={t(review === null ? "settings.bankEmails.recent" : "settings.bankEmails.toReview")}
                >
                    <MailList db={db} items={[item]} />
                </SettingsCard>
            )}
            <Note>{t("settings.bankEmails.works.note")}</Note>
            <CopyCard label={t("settings.bankEmails.address")} value={setup.address} />
        </StepScreen>
    );
}
