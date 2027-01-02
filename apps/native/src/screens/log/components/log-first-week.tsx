import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as Cause from "effect/Cause";
import { useRouter } from "expo-router";
import { useRef } from "react";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useMeta } from "@/data/app-meta";
import { useEntryUsage } from "@/data/autolog-cap";
import { useFirstWeek } from "@/data/transactions";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { dueAutologNudge } from "@/domain/autolog-cap";
import { WEEK_DAYS } from "@/domain/first-week";
import type { FirstWeek } from "@/domain/first-week";
import { paywallHref } from "@/domain/paywall-trigger";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { useWhen } from "@/lib/lifecycle";
import { posthog } from "@/lib/posthog";
import { trackPaywallEvent } from "@/screens/paywall/analytics";
import { SILENT } from "@/state/atom-command";
import { dismissFirstWeekCommand } from "@/state/first-week-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

import { LogNewYear } from "./log-new-year";

interface LogFirstWeekProps {
    db: Database;
    /** What holds the slot when neither this card nor the New Year one is due. */
    fallback: ReactNode;
}

/** A free owner's own first days, from day 7 to 14; it yields to the auto-log nudge and is closed for good. */
export function LogFirstWeek({ db, fallback }: LogFirstWeekProps) {
    const router = useRouter();
    const nowMs = useNow();
    const locked = useProLocked();
    const dismissed = useMeta(db, "firstWeekDismissed");
    const access = useMeta(db, "autologAccess");
    const nudgeDue = dueAutologNudge(useEntryUsage(db).usage, access, useMeta(db, "autologNudge"), nowMs) !== null;
    const { accountId } = useAuthSession();
    const week = useFirstWeek(db, accountId, nowMs, locked && !dismissed && !nudgeDue);
    const dismiss = useAtomAction(
        dismissFirstWeekCommand,
        { onFailure: (cause) => console.warn("[outlayr] closing the first-week card failed", Cause.squash(cause)) },
        SILENT
    );
    const viewed = useRef(false);
    useWhen(week !== null, () => {
        if (!viewed.current) {
            viewed.current = true;
            trackPaywallEvent("first_week_viewed", {});
        }
        return undefined;
    });

    if (week === null) {
        return nudgeDue ? null : <LogNewYear db={db} fallback={fallback} />;
    }
    return (
        <FirstWeekCard
            onClose={() => {
                posthog?.capture("first_week_dismissed");
                dismiss(db);
            }}
            onOpen={() => {
                posthog?.capture("first_week_tapped");
                router.push(paywallHref("first_week"));
            }}
            week={week}
        />
    );
}

interface FirstWeekCardProps {
    onClose: () => void;
    onOpen: () => void;
    week: FirstWeek;
}

export function FirstWeekCard({ onClose, onOpen, week }: FirstWeekCardProps) {
    const t = useTranslation();
    const colors = useColors();
    const stacked = useAccessibilityTextSize();
    const cells = [
        { label: t("log.firstWeek.entries"), value: String(week.entries) },
        { label: t("log.firstWeek.days"), value: `${week.days}/${WEEK_DAYS}` },
        { label: t("log.firstWeek.categories"), value: String(week.categories) },
    ];
    const seePro = t("log.firstWeek.seePro");

    return (
        <View className="border-border my-2 border-y">
            <View className="min-h-11 flex-row items-center justify-between gap-3">
                <Text className="text-foreground text-subtitle font-sans-semibold shrink">
                    {t("log.firstWeek.title")}
                </Text>
                <Pressable
                    accessibilityLabel={t("common.close")}
                    accessibilityRole="button"
                    className="active:opacity-60"
                    hitSlop={12}
                    onPress={onClose}
                >
                    <HugeiconsIcon color={colors.muted} icon={Cancel01Icon} size={16} strokeWidth={2.2} />
                </Pressable>
            </View>
            <View
                accessible
                accessibilityLabel={cells.map((cell) => `${cell.label}, ${cell.value}`).join(", ")}
                className={cn("border-border border-t py-2.5", !stacked && "flex-row")}
            >
                {cells.map((cell, index) => (
                    <View
                        className={cn(
                            "gap-0.5",
                            !stacked && "flex-1",
                            index > 0 &&
                                (stacked ? "border-border mt-2.5 border-t pt-2.5" : "border-border border-l pl-4")
                        )}
                        key={cell.label}
                    >
                        <Text className="text-muted text-footnote font-sans-medium">{cell.label}</Text>
                        <Text className="text-foreground text-title font-sans-bold tabular-nums">{cell.value}</Text>
                    </View>
                ))}
            </View>
            <Pressable
                accessibilityRole="button"
                className="border-border min-h-11 flex-row items-center gap-1 border-t active:opacity-60"
                onPress={onOpen}
            >
                <Text className="text-tint text-subtitle font-sans-semibold shrink">{seePro}</Text>
                <HugeiconsIcon color={colors.tint} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
            </Pressable>
        </View>
    );
}
