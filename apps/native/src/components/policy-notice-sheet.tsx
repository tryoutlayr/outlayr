import { useAtomValue } from "@effect/atom-react/Hooks";
import type { PolicyNotice } from "@outlayr/backend/confect/legal";
import { utcDateString } from "@outlayr/money/dates";
import * as Cause from "effect/Cause";
import { useSegments } from "expo-router";
import { BottomSheet } from "panelui-native/components/bottom-sheet";
import { Button } from "panelui-native/components/button";
import { cn } from "panelui-native/utils/cn";
import { useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { useAppLockOpen } from "@/components/app-lock-gate";
import { useAuthCovered } from "@/components/auth-cover";
import { MonoLabel } from "@/components/mono-label";
import { PromptSheet } from "@/components/prompt-sheet";
import { Text } from "@/components/text";
import { useUpdateWaiting } from "@/components/update-sheet";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { formatTargetDate } from "@/domain/dates";
import { pendingNotices, policyNoticeDue } from "@/domain/policy-notice";
import { useLanguage, useTranslation } from "@/i18n/context";
import { languageSubtag } from "@/i18n/languages";
import type { Language } from "@/i18n/languages";
import { openInAppBrowser } from "@/lib/app-handoff";
import { legalUrl } from "@/lib/legal-url";
import { policyNoticesAtom } from "@/lib/policy-notices";
import { SILENT } from "@/state/atom-command";
import { useScreenTurn } from "@/state/screen-turn";
import { setNumberSettingCommand } from "@/state/settings-commands";
import { useAtomAction } from "@/state/use-atom-action";

const noticeLanguage = (language: Language) => {
    const subtag = languageSubtag(language);
    return subtag === "de" || subtag === "es" || subtag === "fr" || subtag === "pt" ? subtag : "en";
};

const LIST_MAX_SCREEN_SHARE = 0.5;

const pendingKey = (notices: readonly PolicyNotice[]) =>
    notices.map(({ document, effectiveAtMs }) => `${document}:${effectiveAtMs}`).join(",");

export function PolicyNoticeSheet() {
    const db = useDatabase();
    const onTabs = useSegments()[0] === "(tabs)";
    const lockOpen = useAppLockOpen();
    const covered = useAuthCovered();
    const updateDue = useUpdateWaiting();
    const notices = useAtomValue(policyNoticesAtom);
    const privacySeen = useMeta(db, "privacyNoticeSeen");
    const termsSeen = useMeta(db, "termsNoticeSeen");
    const pending = pendingNotices(notices, { privacy: privacySeen, terms: termsSeen });
    const [shown, setShown] = useState(pending);
    if (pending.length > 0 && pendingKey(pending) !== pendingKey(shown)) {
        setShown(pending);
    }
    const setSeen = useAtomAction(
        setNumberSettingCommand,
        { onFailure: (cause) => console.error("Saving the policy notice failed", Cause.squash(cause)) },
        SILENT
    );

    // UIKit drops a sheet asked for over another, and that close would count as Got it for a notice nobody saw.
    const due = policyNoticeDue({
        covered,
        hasPending: pending.length > 0,
        lockOpen,
        onTabs,
        updateDue,
    });
    const open = useScreenTurn("notice", due);

    const [only] = shown;
    if (!only) {
        return null;
    }

    const acknowledge = () => {
        for (const { document, effectiveAtMs } of shown) {
            setSeen({ db, key: `${document}NoticeSeen`, value: effectiveAtMs });
        }
    };
    return <PolicyNoticeSheetView notices={shown} onAcknowledge={acknowledge} open={open} />;
}

export function PolicyNoticeSheetView({
    notices,
    onAcknowledge,
    open,
}: {
    readonly notices: readonly PolicyNotice[];
    readonly onAcknowledge: () => void;
    readonly open: boolean;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { height: screenHeight } = useWindowDimensions();
    const [only] = notices;
    if (!only) {
        return null;
    }
    const single = notices.length === 1;
    const documentName = (document: PolicyNotice["document"]) =>
        t(document === "privacy" ? "policyNotice.privacyName" : "policyNotice.termsName");

    return (
        <PromptSheet onDismiss={onAcknowledge} open={open}>
            <View className="gap-1 pb-4">
                <Text accessibilityRole="header" className="text-foreground font-sans-semibold text-title">
                    {single
                        ? t(only.document === "privacy" ? "policyNotice.privacy" : "policyNotice.terms")
                        : t("policyNotice.both")}
                </Text>
                <MonoLabel>
                    {t("policyNotice.meta", {
                        date: formatTargetDate(
                            new Date(
                                `${utcDateString(Math.max(...notices.map((notice) => notice.postedAtMs)))}T12:00:00`
                            ),
                            language
                        ),
                    })}
                </MonoLabel>
            </View>
            <BottomSheet.Body style={{ maxHeight: screenHeight * LIST_MAX_SCREEN_SHARE }}>
                {notices.map(({ changes: byLanguage, document }, section) => {
                    const changes = byLanguage[noticeLanguage(language)];
                    return (
                        <View className={cn(section > 0 && "pt-4")} key={document}>
                            {single ? null : (
                                <MonoLabel accessibilityRole="header" className="pb-1.5">
                                    {documentName(document)}
                                </MonoLabel>
                            )}
                            {changes.map((change, index) => (
                                <View
                                    className={cn(
                                        "border-border border-t py-2.5",
                                        index === changes.length - 1 && "border-b"
                                    )}
                                    key={change.label}
                                >
                                    <Text className="text-body text-foreground">{change.label}</Text>
                                    {change.detail ? (
                                        <Text className="text-footnote text-muted pt-0.5 leading-snug">
                                            {change.detail}
                                        </Text>
                                    ) : null}
                                </View>
                            ))}
                        </View>
                    );
                })}
            </BottomSheet.Body>
            <Text className="text-footnote text-muted pt-3 pb-5 leading-snug">{t("policyNotice.inEffect")}</Text>
            <View className="flex-row gap-2.5">
                {notices.map(({ document }) => (
                    <Button
                        className="flex-1 rounded-full"
                        key={document}
                        onPress={() => openInAppBrowser(legalUrl(document, language))}
                        size="md"
                        variant="primary"
                    >
                        {single ? t("policyNotice.read") : documentName(document)}
                    </Button>
                ))}
            </View>
            <Button className="mt-2.5 rounded-full" fullWidth onPress={onAcknowledge} size="md" variant="ghost">
                {t("policyNotice.ok")}
            </Button>
        </PromptSheet>
    );
}
