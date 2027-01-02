import { useAtomValue } from "@effect/atom-react/Hooks";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { Image } from "expo-image";
import { Platform, Pressable, useWindowDimensions, View } from "react-native";

import oriWave from "@/assets/images/ori/wave.webp";
import { fittingSize, longestWord } from "@/components/settings/fitting-size";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useRevenueCat } from "@/contexts/revenuecat-context";
import { useAutologUsage } from "@/data/autolog-cap";
import { useSyncStatus } from "@/data/use-sync-status";
import type { AccountState } from "@/domain/account";
import { profileView } from "@/domain/settings-profile";
import type { ProfileView } from "@/domain/settings-profile";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useEverythingSynced } from "@/hooks/use-everything-synced";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useLanguage, useTranslation } from "@/i18n/context";
import { authClient, useAuthClientSession } from "@/lib/auth-client";
import { useAuthSession } from "@/lib/auth-session";
import { proTermAtom, UNKNOWN_PRO_TERM } from "@/lib/pro-status";
import { CARDS_WIDTH, useReadableGutter, useScreenSize } from "@/navigation/screen-frame";
import { useAreaColors } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";

const BADGE_TEXT = {
    free: "pro.col.free",
    pro: "pro.col.pro",
    signIn: "settings.home.signIn",
} as const;

/** `text-body` and `text-footnote`, and how much wider bold letters are than `longestWord` counts. */
const TITLE_SIZE = 16;
const DETAIL_SIZE = 13;
const BOLD = 1.03;

const LINK_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-tint";

function Badge({ kind }: { kind: NonNullable<ProfileView["badge"]> }) {
    const t = useTranslation();
    const label = t(BADGE_TEXT[kind]);
    if (kind !== "pro") {
        return <Text className={cn("text-label font-sans-bold", LINK_CLASS)}>{label}</Text>;
    }
    return (
        <View className="bg-pro rounded-[9px] px-2 py-0.5" style={{ borderCurve: "continuous" }}>
            <Text className="text-label font-sans-bold text-pro-foreground">{label}</Text>
        </View>
    );
}

interface ProfileCardProps {
    onPress: () => void;
    /** Its page is beside the list on a wide screen. */
    selected?: boolean;
    view: ProfileView;
}

export function ProfileCard({ onPress, selected = false, view }: ProfileCardProps) {
    const t = useTranslation();
    const colors = useColors();
    const { ground } = useAreaColors("account");
    const largeText = useAccessibilityTextSize();
    const { fontScale } = useWindowDimensions();
    const room = useScreenSize().width - useReadableGutter(16, CARDS_WIDTH) * 2;
    const { badge, detail, failed, title } = view;
    const badgeText = badge === null ? null : t(BADGE_TEXT[badge]);
    return (
        // Without the key the row keeps its stacked widths when the text gets smaller, as `AreaTilePair` does.
        <Pressable
            accessibilityLabel={[title, detail, badgeText].filter(Boolean).join(", ")}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className={cn(
                "min-h-[52px] gap-3 py-1 active:opacity-60",
                // Bleeds past its own inset, which stays what it is on a phone.
                selected && "bg-surface-secondary -mx-2 rounded-[14px] px-2",
                largeText ? "items-start" : "flex-row items-center"
            )}
            key={largeText ? "stacked" : "row"}
            onPress={onPress}
            testID="settings-profile"
        >
            <View className="size-[42px] items-center overflow-hidden rounded-full" style={{ backgroundColor: ground }}>
                <Image
                    accessible={false}
                    contentFit="contain"
                    source={oriWave}
                    style={{ height: 56, marginTop: -9, width: 56 }}
                />
            </View>
            <View className={largeText ? "items-start gap-1" : "flex-1"}>
                <Text
                    className="text-body font-sans-bold text-foreground"
                    numberOfLines={largeText ? undefined : 2}
                    style={
                        largeText && { fontSize: fittingSize(TITLE_SIZE, longestWord(title) * BOLD, room, fontScale) }
                    }
                >
                    {title}
                </Text>
                {detail === null ? null : (
                    <Text
                        className={cn("text-footnote", failed ? "text-danger" : "text-muted")}
                        style={
                            largeText && { fontSize: fittingSize(DETAIL_SIZE, longestWord(detail), room, fontScale) }
                        }
                    >
                        {detail}
                    </Text>
                )}
                {largeText && badge !== null ? <Badge kind={badge} /> : null}
            </View>
            {largeText ? null : (
                <>
                    {badge === null ? null : <Badge kind={badge} />}
                    <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
                </>
            )}
        </Pressable>
    );
}

function useAccountState(): AccountState {
    const { data: session, isPending } = useAuthClientSession();
    const { accountId } = useAuthSession();
    if (session && accountId !== null) {
        return { kind: "signed-in", user: session.user };
    }
    return { kind: isPending ? "pending" : "signed-out" };
}

const useAccount: () => AccountState = authClient === null ? () => ({ kind: "signed-out" }) : useAccountState;

export function ProfileRow({ onPress, selected }: Omit<ProfileCardProps, "view">) {
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const account = useAccount();
    const entitlement = useRevenueCat();
    const locked = useProLocked();
    const usage = useAutologUsage(db);
    const sync = useSyncStatus(db);
    const everythingSynced = useEverythingSynced(db, sync);
    const term = AsyncResult.getOrElse(
        useAtomValue(proTermAtom(entitlement.kind !== "unconfigured")),
        () => UNKNOWN_PRO_TERM
    );
    const view = profileView(
        {
            account,
            autologs: locked && usage.access !== "open" ? { cap: usage.cap, used: usage.used } : null,
            paymentFailed: term.fixPaymentUrl !== null,
            plan: entitlement.kind === "pro" || entitlement.kind === "free" ? entitlement.kind : null,
            status: term.status,
            sync: { ...sync, everythingSynced, heldByLimit: sync.heldByLimit !== null },
        },
        t,
        language
    );
    return <ProfileCard onPress={onPress} selected={selected} view={view} />;
}
