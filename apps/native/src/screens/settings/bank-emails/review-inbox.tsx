import { AmountsHiddenContext } from "@/components/amount-text";
import { AreaPicture } from "@/components/settings/area-header";
import { SettingsCard } from "@/components/settings/settings-card";
import { useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { goesWithPendingDelete } from "@/data/card-fees-core";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { useBankMail } from "@/hooks/use-bank-emails";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

import { banksOf, MailList, reviewStart, toMailItem, useMailItems } from "./mail-list";
import { banksArt, CenteredLink, LoadingStep, StepScreen } from "./parts";
import { useBankEmailReview } from "./use-review-items";

/** Every email that waits for the user, over the ones that do not. */
export function ReviewInbox() {
    const t = useTranslation();
    const router = usePageRouter();
    const db = useDatabase();
    const hidden = useSetting("hideAmounts");
    const { loaded } = useBankMail();
    const { pendingId } = useDeferredDelete("row");
    const waiting = useBankEmailReview(db)
        .filter((item) => item.row === null || !goesWithPendingDelete(item.row, pendingId))
        .map(toMailItem);
    const others = useMailItems(db).filter((item) => reviewStart(item) === null);
    const anyWaiting = waiting.length > 0;
    if (!loaded && !anyWaiting) {
        return <LoadingStep />;
    }
    return (
        <AmountsHiddenContext value={hidden}>
            <StepScreen
                header={
                    <AreaPicture
                        art={banksArt(banksOf(waiting))}
                        title={t(anyWaiting ? "settings.bankEmails.toReview" : "settings.bankEmails.recent")}
                    />
                }
                // A link here while a step is open reuses its screen, and with it the step's "1 of 3".
                title={t("nav.settings.bankEmails")}
            >
                {anyWaiting ? (
                    <SettingsCard>
                        <MailList all db={db} items={waiting} />
                    </SettingsCard>
                ) : null}
                {others.length > 0 ? (
                    <SettingsCard title={anyWaiting ? t("settings.bankEmails.recent") : undefined}>
                        <MailList db={db} items={others} />
                    </SettingsCard>
                ) : null}
                <CenteredLink
                    label={t("settings.bankEmails.nothingArrived")}
                    onPress={() => router.push("/settings/integrations/emails/trouble")}
                />
            </StepScreen>
        </AmountsHiddenContext>
    );
}
