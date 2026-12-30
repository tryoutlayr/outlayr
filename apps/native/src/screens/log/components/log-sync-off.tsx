import { useAtomValue } from "@effect/atom-react/Hooks";
import * as Cause from "effect/Cause";
import { useNetworkState } from "expo-network";
import { useSegments } from "expo-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Keyboard, Platform, Pressable, useWindowDimensions, View } from "react-native";
import type { ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BusyText } from "@/components/busy-text";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useMeta } from "@/data/app-meta";
import type { Database } from "@/db/client";
import { syncLimitCount, syncLimitDetail } from "@/domain/sync-status";
import { useFreeSyncSheetDue, useMayAwaitFreeSync } from "@/hooks/use-free-sync-sheet-due";
import { useLongWait } from "@/hooks/use-long-wait";
import { useProductNewsDue } from "@/hooks/use-product-news-due";
import { useSyncSwitch } from "@/hooks/use-sync-switch";
import { useTranslation } from "@/i18n/context";
import { activeProfileId } from "@/lib/active-profile";
import { useAppActive } from "@/lib/app-state";
import { useAuthSession } from "@/lib/auth-session";
import { useCloudAuthenticated, useCloudSocketDown } from "@/lib/convex";
import { useLatest, useMirror, useOnChange } from "@/lib/lifecycle";
import { notifyFailure } from "@/lib/notify";
import { usePendingInviteLink } from "@/lib/pending-invite-link";
import { syncPass, useSyncPass } from "@/lib/sync-pass";
import { SILENT } from "@/state/atom-command";
import { paymentAlertsOpenAtom, paymentAlertsRequestAtom } from "@/state/payment-alerts";
import { keepSyncOffCommand, offerSyncNoticeCommand } from "@/state/sync-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";
import { useTour } from "@/tour/tour-context";

import { LogUnfold } from "./log-unfold";

const LOG_TAB = "(transactions)";
/** iOS draws the header over the list, so a row under it is out of sight too. */
const HEADER_HEIGHT = 44;

/** Asks once whether sync should stay off in Personal, for a phone where nobody may have chosen that. */
export function LogSyncOff({ db }: { db: Database }) {
    const { accountId } = useAuthSession();
    return accountId === null || activeProfileId() !== undefined ? null : (
        <SyncOffRow accountId={accountId} db={db} key={accountId} />
    );
}

function usePromptsWaiting(db: Database): boolean {
    const { active, blocked, seen } = useTour();
    const appActive = useAppActive();
    const reviewing = useMeta(db, "reviewPending");
    const heardFromDue = useMeta(db, "heardFromDue");
    const analytics = useMeta(db, "shareAnalytics");
    const invited = usePendingInviteLink() !== null;
    const freeSyncDue = useFreeSyncSheetDue();
    const productNewsDue = useProductNewsDue();
    const alertsOpen = useAtomValue(paymentAlertsOpenAtom);
    const alertsRequested = useAtomValue(paymentAlertsRequestAtom);
    return (
        blocked ||
        active !== null ||
        !seen?.has("log") ||
        !appActive ||
        reviewing ||
        (heardFromDue && analytics) ||
        invited ||
        freeSyncDue ||
        productNewsDue ||
        alertsOpen ||
        alertsRequested
    );
}

/** What was true when "Turn on sync" was tapped, so only what comes after counts as its outcome. */
interface Sending {
    readonly offline: boolean;
    readonly passes: number;
}

type Stage = "ask" | "syncing" | "offline";

function SyncOffRow({ accountId, db }: { accountId: string; db: Database }) {
    const t = useTranslation();
    const slot = useRef<ViewInstance>(null);
    const { height } = useWindowDimensions();
    const top = useSafeAreaInsets().top + HEADER_HEIGHT;
    const { busy, enabled, owned, toggle, waitingForOptIn } = useSyncSwitch(db);
    const notice = useMeta(db, "syncOffNotice")[accountId];
    const awaitsYes = useMayAwaitFreeSync();
    const promptsWaiting = usePromptsWaiting(db);
    const [sending, setSending] = useState<Sending | null>(null);

    const offer = useAtomAction(
        offerSyncNoticeCommand,
        { onFailure: (cause) => console.warn("[outlayr] offering the sync notice failed", Cause.squash(cause)) },
        SILENT
    );
    const keepOff = useAtomAction(
        keepSyncOffCommand,
        {
            onFailure: (cause) => {
                console.error("[outlayr] keeping sync off failed", Cause.squash(cause));
                notifyFailure({ body: t("settings.sync.failedBody"), title: t("settings.sync.failedTitle") });
            },
        },
        SILENT
    );

    const segments: readonly string[] = useSegments();
    const tab = segments[0] === "(tabs)" ? (segments[1] ?? null) : null;
    const clear = useLatest(tab === LOG_TAB && !awaitsYes && !promptsWaiting);
    useOnChange([tab], ([next], [previous]) => {
        if (next !== null && next !== LOG_TAB) {
            setSending((current) => (current?.offline ? null : current));
        }
        // A launch and a screen closing over the Log come from no tab.
        if (next !== LOG_TAB || previous === null || notice !== undefined || !owned || enabled) {
            return undefined;
        }
        // Opening above what is on screen would push it away, so a scrolled Log waits for the next visit.
        slot.current?.measureInWindow((_x, y) => {
            if (y >= top && y < height && clear.current && !Keyboard.isVisible()) {
                offer({ accountId, db });
            }
        });
        return undefined;
    });

    // Pro can lapse with the question open, which leaves a free account that never said yes.
    const asking = owned && !enabled && notice === "offered" && !waitingForOptIn;
    const stage = useSendingStage(db, { asking, enabled, sending, setSending });
    useOnChange([enabled], ([on]) => {
        if (!on) {
            setSending(null);
        }
        return undefined;
    });

    return (
        <View collapsable={false} ref={slot}>
            <LogUnfold away={tab !== LOG_TAB} stage={stage} top={top}>
                {(shown: Stage) =>
                    shown === "ask" ? (
                        <SyncOffAsk
                            busy={busy || !asking}
                            onKeepOff={() => keepOff({ accountId, db })}
                            onTurnOn={() => {
                                setSending({ offline: false, passes: syncPass().ended });
                                toggle(true);
                            }}
                        />
                    ) : (
                        <SyncOffProgress stage={shown} />
                    )
                }
            </LogUnfold>
        </View>
    );
}

interface SendingInput {
    readonly asking: boolean;
    readonly enabled: boolean;
    readonly sending: Sending | null;
    readonly setSending: (next: Sending | null) => void;
}

/** The row from the tap on "Turn on sync" until the first pass ends, or the question while there is none. */
function useSendingStage(db: Database, { asking, enabled, sending, setSending }: SendingInput): Stage | null {
    const t = useTranslation();
    const pass = useSyncPass();
    const disconnected = useNetworkState().isConnected === false;
    const socketDown = useCloudSocketDown();
    const authenticated = useCloudAuthenticated();
    const offline = disconnected || socketDown || !authenticated;
    const signedOut = useMeta(db, "syncSignedOut");

    const sent = sending !== null && enabled;
    const outcome = sent && pass.ended !== sending.passes ? pass.outcome : null;
    const held = outcome === "held" ? pass.held : null;
    const failed = outcome === "failed" && !offline;
    const over = outcome === "synced" || outcome === "held" || (outcome !== null && !offline);
    const slow = useLongWait(sent && pass.running && !over && !offline);

    if (sent && !over && offline && (!sending.offline || sending.passes !== pass.ended)) {
        // A pass the lost connection broke is not this one's outcome: the engine tries again once it is back.
        setSending({ offline: true, passes: pass.ended });
    }

    useMirror([failed, held], () => {
        if (held !== null) {
            notifyFailure({
                body: t(syncLimitDetail(held), { count: syncLimitCount(held) }),
                title: t("settings.sync.overLimit"),
            });
        } else if (failed) {
            notifyFailure(
                signedOut
                    ? { body: t("settings.sync.sessionEndedDetail"), title: t("settings.sync.sessionEnded") }
                    : { body: t("log.syncOff.failedBody"), title: t("log.syncOff.failedTitle") }
            );
        }
        return undefined;
    });
    // After the report above: clearing while rendering would drop an outcome before anyone read it.
    useMirror([over && !slow], ([done]) => {
        if (done) {
            setSending(null);
        }
        return undefined;
    });

    if (asking) {
        return "ask";
    }
    if (!sent || (over && !slow)) {
        return null;
    }
    if (offline && !over) {
        return "offline";
    }
    if (slow) {
        return "syncing";
    }
    return sending.offline ? "offline" : "ask";
}

function Frame({ children }: { children: ReactNode }) {
    return <View className="border-border mb-3 border-y py-3.5">{children}</View>;
}

export function SyncOffAsk({
    busy,
    onKeepOff,
    onTurnOn,
}: {
    busy: boolean;
    onKeepOff: () => void;
    onTurnOn: () => void;
}) {
    const t = useTranslation();
    const [before, after] = t("log.syncOff.later").split("{path}");
    const path = [t("settings.screenTitle"), t("settings.sync.navTitle"), t("settings.sync.toggle")].join(" › ");
    const turnOn = <Choice disabled={busy} key="on" label={t("log.syncOff.turnOn")} onPress={onTurnOn} />;
    const keepOff = <Choice disabled={busy} key="off" label={t("log.syncOff.keepOff")} onPress={onKeepOff} />;
    const android = Platform.OS === "android";
    return (
        <Frame>
            <Text accessibilityRole="header" className="text-foreground text-body font-sans-semibold">
                {t("log.syncOff.title")}
            </Text>
            <Text className="text-foreground text-body pt-0.5">{t("log.syncOff.body")}</Text>
            <Text className="text-muted text-subtitle pt-1.5">
                {before}
                <Text className="text-foreground font-sans-semibold">{path}</Text>
                {after}
            </Text>
            <View className={cn("-mb-2 flex-row flex-wrap gap-x-6 pt-1.5", android && "justify-end")}>
                {android ? [keepOff, turnOn] : [turnOn, keepOff]}
            </View>
        </Frame>
    );
}

function Choice({ disabled, label, onPress }: { disabled: boolean; label: string; onPress: () => void }) {
    return (
        <Pressable
            accessibilityRole="button"
            className="min-h-11 justify-center active:opacity-60"
            disabled={disabled}
            hitSlop={{ left: 8, right: 8 }}
            onPress={onPress}
        >
            <Text className="text-tint text-body font-sans-semibold">{label}</Text>
        </Pressable>
    );
}

export function SyncOffProgress({ stage }: { stage: Exclude<Stage, "ask"> }) {
    const t = useTranslation();
    const colors = useColors();
    const syncing = stage === "syncing";
    const title = syncing ? t("log.syncOff.syncing", { name: t("profiles.personal") }) : t("log.syncOff.onTitle");
    const detail = t(syncing ? "log.syncOff.syncingDetail" : "log.syncOff.offlineDetail");
    return (
        <Frame>
            {/* iOS leaves the masked text out of the accessibility tree. */}
            <View accessible accessibilityLabel={`${title}. ${detail}`} accessibilityLiveRegion="polite">
                {syncing ? (
                    <BusyText className="text-body font-sans-semibold" color={colors.foreground}>
                        {title}
                    </BusyText>
                ) : (
                    <Text className="text-foreground text-body font-sans-semibold">{title}</Text>
                )}
                <Text className="text-muted text-subtitle pt-0.5">{detail}</Text>
            </View>
        </Frame>
    );
}
