import { useRouter } from "expo-router";

import { IdentityFlyUpSheetHost } from "@/components/identity-fly-up";
import { IdentityPickerHost, TRANSACTION_TABS } from "@/components/identity-picker-content";
import { useIdentityDraft, useSetLinkedWebsite } from "@/contexts/identity-draft-context";
import { useTranslation } from "@/i18n/context";

export default function IdentityPickerScreen() {
    const { draft, setDraft } = useIdentityDraft();
    const setLinkedWebsite = useSetLinkedWebsite();
    const router = useRouter();
    const t = useTranslation();

    return (
        <IdentityFlyUpSheetHost>
            {/* No used-colour dimming here: only categories must not share a colour. */}
            <IdentityPickerHost
                onChange={setDraft}
                onDone={() => router.back()}
                onLinkedWebsite={setLinkedWebsite}
                tabs={TRANSACTION_TABS}
                title={t("transaction.identity.hero.logo")}
                value={draft}
            />
        </IdentityFlyUpSheetHost>
    );
}
