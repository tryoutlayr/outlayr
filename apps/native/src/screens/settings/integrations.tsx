import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { AiConsentPromptSheet } from "@/components/ai-consent";
import { AssistantMark } from "@/components/assistant-mark";
import { LinkRow, SettingsSection, ToggleRow } from "@/components/list/list-row";
import { LimitRow } from "@/components/settings/free-plan-section";
import { RowAnchor, RowFocus } from "@/components/settings/row-focus";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { Text } from "@/components/text";
import { useAppSettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useAutologUsage } from "@/data/autolog-cap";
import { remoteEnrichmentOn } from "@/data/settings-core";
import { ASSISTANTS } from "@/domain/assistants";
import type { ConnectedApp } from "@/domain/assistants";
import { formatSentenceDate } from "@/domain/dates";
import { ORI_CHATS_FROM_SETTINGS } from "@/domain/ori-open";
import { FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";
import { useMcpConnections } from "@/hooks/use-mcp-connections";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { openInAppBrowser } from "@/lib/app-handoff";
import { useAuthSession } from "@/lib/auth-session";
import { legalUrl } from "@/lib/legal-url";
import { saveAiConsentCommand, setBoolSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

import { useHubAutologRows } from "./hub-autolog-rows";
import { CardsSection } from "./wallet-parts";

const TILE_MARK = 40;

function ConnectedAppRow({ app, language, onPress }: { app: ConnectedApp; language: Language; onPress: () => void }) {
    const t = useTranslation();
    const mark = app.assistant?.mark ?? null;
    return (
        <LinkRow
            detail={
                app.lastUsedAt === undefined
                    ? t("settings.hub.notUsedYet")
                    : t("settings.hub.lastUsed", { when: formatSentenceDate(new Date(app.lastUsedAt), language) })
            }
            icon="Plug"
            leading={mark === null ? undefined : <AssistantMark id={mark} size={26} />}
            onPress={onPress}
            title={app.label === "" ? t("settings.hub.unnamedApp") : app.label}
            value={t("settings.hub.connected")}
        />
    );
}

export function Integrations() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const rows = useHubAutologRows(db);
    const connections = useMcpConnections();
    const locked = useProLocked();
    const usage = useAutologUsage(db);

    const apps = connections.kind === "ready" ? connections.apps : [];
    const onRows = rows.filter((row) => row.on);
    const offRows = rows.filter((row) => !row.on);
    const connected = new Set(apps.flatMap((app) => (app.assistant === null ? [] : [app.assistant.id])));
    const tiles = ASSISTANTS.filter((assistant) => assistant.id !== "others" && !connected.has(assistant.id));
    const openAssistant = (id: string) =>
        router.push({ params: { id }, pathname: "/settings/integrations/assistant/[id]" });
    const allowance = locked ? (
        <LimitRow
            detail={
                usage.reset
                    ? t("settings.usage.resets", { date: formatSentenceDate(usage.reset, language) })
                    : undefined
            }
            label={t("settings.freePlan.pool")}
            limit={FREE_FILLED_PER_MONTH}
            onPress={() => router.push("/settings/usage")}
            segments={10}
            used={usage.used}
        />
    ) : null;
    const allowanceInAutolog = locked && onRows.length === 0;
    const showSetup = onRows.length > 0 || apps.length > 0;
    const showAutolog = offRows.length > 0 || (allowanceInAutolog && rows.length > 0);
    const walletOn = rows.some((row) => row.key === "wallet" && row.on);

    return (
        <RowFocus>
            {(scroll) => (
                <SettingsScreen {...scroll}>
                    {showSetup ? (
                        <SettingsSection title={t("settings.hub.yourSetup")}>
                            {onRows.map((row) => (
                                <LinkRow key={row.key} {...row.props} />
                            ))}
                            {locked && onRows.length > 0 ? allowance : null}
                            {apps.map((app) => (
                                <ConnectedAppRow
                                    app={app}
                                    key={app.key}
                                    language={language}
                                    onPress={() => openAssistant(app.assistant?.id ?? "others")}
                                />
                            ))}
                        </SettingsSection>
                    ) : null}

                    {showAutolog ? (
                        <SettingsSection title={t("settings.hub.autolog")}>
                            {offRows.map((row) => (
                                <LinkRow key={row.key} {...row.props} />
                            ))}
                            {allowanceInAutolog ? allowance : null}
                        </SettingsSection>
                    ) : null}

                    <SettingsSection title={t("settings.hub.connectAssistant")}>
                        {tiles.length > 0 ? (
                            <View className="border-border flex-row border-b">
                                {tiles.map((assistant) => {
                                    const label =
                                        assistant.nameKey === undefined ? assistant.name : t(assistant.nameKey);
                                    return (
                                        <Pressable
                                            accessibilityLabel={label}
                                            accessibilityRole="button"
                                            className="flex-1 items-center gap-1.5 py-3.5 active:opacity-60"
                                            key={assistant.id}
                                            onPress={() => openAssistant(assistant.id)}
                                        >
                                            {assistant.mark === null ? null : (
                                                <AssistantMark id={assistant.mark} size={TILE_MARK} />
                                            )}
                                            <Text className="text-foreground text-subtitle" numberOfLines={1}>
                                                {label}
                                            </Text>
                                        </Pressable>
                                    );
                                })}
                            </View>
                        ) : null}
                        <LinkRow
                            detail={t("settings.hub.othersDetail")}
                            leading={<AssistantMark id="vscode" size={26} />}
                            onPress={() => openAssistant("others")}
                            title={t("settings.hub.others")}
                        />
                    </SettingsSection>

                    <SettingsSection title={t("settings.hub.automations")}>
                        <LinkRow
                            icon="Plug"
                            onPress={() => router.push("/settings/integrations/webhooks")}
                            title={t("nav.settings.webhooks")}
                        />
                    </SettingsSection>

                    <AiSection />

                    <CardsSection db={db} showEmpty={walletOn} />

                    <SettingsSection>
                        <LinkRow
                            icon="Lightbulb"
                            onPress={() => router.push("/settings/suggest")}
                            title={t("settings.hub.suggest")}
                        />
                    </SettingsSection>

                    <Text className="text-muted text-subtitle pt-6">{t("settings.hub.neverMovesMoney")}</Text>
                </SettingsScreen>
            )}
        </RowFocus>
    );
}

function AiSection() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const setBool = useAtomAction(setBoolSettingCommand);
    const saveAiConsent = useAtomAction(saveAiConsentCommand);
    const hasSession = useAuthSession().billingId !== null;
    const { state: settings } = useAppSettings();
    const [asking, setAsking] = useState(false);
    const setSmartFill = (value: boolean) => {
        setBool({ db, key: "aiEnrichment", value });
        setBool({ db, key: "groundedLookup", value });
    };
    return (
        <>
            <SettingsSection
                footer={t("settings.smartFill.note")}
                footerLink={{
                    label: t("settings.smartFill.learnMore"),
                    onPress: () => openInAppBrowser(legalUrl("privacy", language, "smartFill")),
                }}
            >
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
                {hasSession ? (
                    <LinkRow
                        icon="BubbleChat"
                        onPress={() => router.push(ORI_CHATS_FROM_SETTINGS)}
                        title={t("settings.row.oriChats")}
                    />
                ) : null}
            </SettingsSection>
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
