import { useRouter } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, View } from "react-native";

import { AiConsentPromptSheet } from "@/components/ai-consent";
import { LinkRow, ToggleRow } from "@/components/list/list-row";
import { RowAnchor } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useAppSettings } from "@/contexts/display-settings-context";
import { remoteEnrichmentOn } from "@/data/settings-core";
import type { Database } from "@/db/client";
import { ORI_CHATS_FROM_SETTINGS } from "@/domain/ori-open";
import { ORI_CHATS_PAGE, useOriChats } from "@/hooks/use-ori-chats";
import { useLanguage, useTranslation } from "@/i18n/context";
import { openInAppBrowser } from "@/lib/app-handoff";
import { useAuthSession } from "@/lib/auth-session";
import { legalUrl } from "@/lib/legal-url";
import { saveAiConsentCommand, setBoolSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

const ANDROID = Platform.OS === "android";
const LINE_CLASS = ANDROID ? "border-m3-outline-variant border-t pt-2" : "border-separator border-t pt-2";
const LINK_CLASS = ANDROID ? "text-m3-primary" : "text-tint";

// The list comes in pages, so a full first page is only a minimum.
const countLabel = (count: number) => (count < ORI_CHATS_PAGE ? String(count) : `${ORI_CHATS_PAGE}+`);

function OriChatsRow() {
    const router = useRouter();
    const t = useTranslation();
    const count = useOriChats({ everywhere: true }).chats?.length ?? 0;
    return (
        <LinkRow
            icon="BubbleChat"
            onPress={() => router.push(ORI_CHATS_FROM_SETTINGS)}
            tint="green"
            title={t("settings.row.oriChats")}
            value={count === 0 ? undefined : countLabel(count)}
        />
    );
}

/** What Outlayr sends to an AI provider and what it keeps from Ori. Turning Smart fill on asks for consent first. */
export function HubAi({ db }: { db: Database }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { state: settings } = useAppSettings();
    const setBool = useAtomAction(setBoolSettingCommand);
    const saveAiConsent = useAtomAction(saveAiConsentCommand);
    const hasSession = useAuthSession().billingId !== null;
    const [asking, setAsking] = useState(false);

    const setSmartFill = (value: boolean) => {
        setBool({ db, key: "aiEnrichment", value });
        setBool({ db, key: "groundedLookup", value });
    };

    return (
        <>
            <SettingsCard title={t("settings.hub.withAi")}>
                <RowAnchor id="smartFill">
                    <ToggleRow
                        icon="WandSparkles"
                        onValueChange={(next) => {
                            if (next && !settings.get("aiConsentV2")) {
                                setAsking(true);
                                return;
                            }
                            setSmartFill(next);
                        }}
                        title={t("settings.smartFill.title")}
                        value={remoteEnrichmentOn(settings.get) || asking}
                    />
                </RowAnchor>
                <View className={LINE_CLASS}>
                    <Text className="text-footnote text-muted">{t("settings.smartFill.note")}</Text>
                    <Pressable
                        accessibilityRole="link"
                        className="min-h-11 justify-center self-start active:opacity-60"
                        onPress={() => openInAppBrowser(legalUrl("privacy", language, "smartFill"))}
                    >
                        <Text className={`text-subtitle font-sans-bold ${LINK_CLASS}`}>
                            {t("settings.smartFill.learnMore")}
                        </Text>
                    </Pressable>
                </View>
                {hasSession ? <OriChatsRow /> : null}
            </SettingsCard>
            <AiConsentPromptSheet
                onAnswer={(allowed) => {
                    if (allowed) {
                        saveAiConsent({ allowed, db });
                        setSmartFill(true);
                    }
                    setAsking(false);
                }}
                open={asking}
            />
        </>
    );
}
