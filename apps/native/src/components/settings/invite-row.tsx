import type { ReferralOverview } from "@outlayr/backend/confect/referrals.spec";
import { REFERRAL_DAYS_TO_EARN, REFERRAL_YEARLY_CAP, referralsEarnOnPayment } from "@outlayr/money/contract";
import { useIsFocused } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useState } from "react";
import { useWindowDimensions, View } from "react-native";

import { useAppLockOpen } from "@/components/app-lock-gate";
import { useAuthCovered } from "@/components/auth-cover";
import { LinkRow } from "@/components/list/list-row";
import { PromptSheet } from "@/components/prompt-sheet";
import { AreaRow } from "@/components/settings/area-row";
import { textWidth } from "@/components/settings/fitting-size";
import { ICON_TILE_SIZE } from "@/components/settings/icon-tile";
import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import { formatSentenceDate } from "@/domain/dates";
import { earnedThisYear, rewardsToAnnounce } from "@/domain/referrals";
import type { ReferredFriend } from "@/domain/referrals";
import { useReferralOverview } from "@/hooks/use-referral-overview";
import { useTickingNow } from "@/hooks/use-usage-limits";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { markRewardsSeenCommand } from "@/lib/referrals";
import { useInDetailPane } from "@/navigation/list-detail";
import { usePageRouter } from "@/navigation/page-router";
import { useReadableGutter, useScreenSize } from "@/navigation/screen-frame";
import { useScreenTurn } from "@/state/screen-turn";
import { useAtomAction } from "@/state/use-atom-action";

const VALUE_SIZE = 14;
/** The card's padding, and the gap after the icon's tile. */
const AROUND_ROW = 24 + 10;
/** The gap before the value, and the arrow after it. */
const AROUND_VALUE = 10 + 22;
/** What a row leaves its value, as its title keeps the other 40%. */
const VALUE_SHARE = 0.6;

/** Whether a line fits at the end of a card's row, which cuts what does not. */
function useFitsAtEnd(value: string): boolean {
    const { fontScale } = useWindowDimensions();
    const { width } = useScreenSize();
    const row = width - useReadableGutter(16) * 2 - AROUND_ROW - ICON_TILE_SIZE;
    return textWidth(value) * VALUE_SIZE * fontScale <= row * VALUE_SHARE - AROUND_VALUE;
}

/** Given in the list of a wide screen, where the page opens beside it. */
type InviteFriendsRowProps = { onPress: () => void; selected: boolean } | { onPress?: never; selected?: never };

export function InviteFriendsRow(props: InviteFriendsRowProps) {
    const { accountId } = useAuthSession();
    return accountId === null ? null : <SignedInInvite {...props} />;
}

function SignedInInvite({ onPress, selected }: InviteFriendsRowProps) {
    const router = usePageRouter();
    const t = useTranslation();
    const overview = useReferralOverview();
    const inPane = useInDetailPane();
    const reward = t("referrals.row.value");
    const atEnd = useFitsAtEnd(reward);
    const open = onPress ?? (() => router.push("/settings/invite"));
    if (overview?.earns === false) {
        return null;
    }
    return (
        <>
            {onPress === undefined ? (
                <LinkRow
                    detail={atEnd ? undefined : reward}
                    icon="Gift"
                    onPress={open}
                    title={t("referrals.title")}
                    value={atEnd ? reward : undefined}
                />
            ) : (
                <AreaRow
                    area="account"
                    detail={reward}
                    icon="Gift"
                    onPress={onPress}
                    selected={selected}
                    title={t("referrals.title")}
                />
            )}
            {/* Beside the list, whose own row already tells it. */}
            {overview && !inPane ? <RewardLanded onInvite={open} overview={overview} /> : null}
        </>
    );
}

function RewardLanded({ onInvite, overview }: { onInvite: () => void; overview: ReferralOverview }) {
    const db = useDatabase();
    const seenAt = useMeta(db, "referralRewardSeen");
    const focused = useIsFocused();
    const lockOpen = useAppLockOpen();
    const covered = useAuthCovered();
    const markSeen = useAtomAction(markRewardsSeenCommand, {});
    const now = useTickingNow(false);
    const fresh = rewardsToAnnounce(overview.friends, seenAt, now);
    const latest = Math.max(0, ...fresh.map((friend) => friend.rewardedAt ?? 0));
    const [shown, setShown] = useState<{ at: number; friends: readonly ReferredFriend[] }>({ at: 0, friends: [] });
    if (latest > shown.at) {
        setShown({ at: latest, friends: fresh });
    }
    // Closed here first, so a failed write cannot keep the turn for a sheet that has gone.
    const [closedAt, setClosedAt] = useState(0);
    const due = shown.at > Math.max(seenAt, closedAt) && focused && lockOpen && !covered;
    // Settings is a tab, where the update and policy sheets open too. A sheet iOS drops would count as a reward seen.
    const open = useScreenTurn("friend-reward", due);
    const dismiss = () => {
        setClosedAt(shown.at);
        markSeen({ db, seenAt: shown.at });
    };

    return (
        <LandedSheet friends={shown.friends} onDismiss={dismiss} onInvite={onInvite} open={open} overview={overview} />
    );
}

function LandedSheet({
    friends,
    onDismiss,
    onInvite,
    open,
    overview,
}: {
    friends: readonly ReferredFriend[];
    onDismiss: () => void;
    onInvite: () => void;
    open: boolean;
    overview: ReferralOverview;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const now = useTickingNow(false);
    const count = friends.length;
    const [first] = friends;
    const name = first?.name ?? t("referrals.friend.unnamed");
    const paid = friends.every((friend) => referralsEarnOnPayment(friend.rewardedAt ?? now));
    let who = paid
        ? t("referrals.landed.whoManyPaid", { count })
        : t("referrals.landed.whoMany", { count, days: REFERRAL_DAYS_TO_EARN });
    if (count === 1) {
        who = paid
            ? t("referrals.landed.whoPaid", { name })
            : t("referrals.landed.who", { days: REFERRAL_DAYS_TO_EARN, name });
    }
    const until = overview.promoEndsAt;
    const banked = overview.bankedMonths > 0 || until === null;

    return (
        <PromptSheet onDismiss={onDismiss} open={open}>
            <View accessible className="items-center">
                <View className="flex-row items-baseline gap-2">
                    <Text className="text-income font-sans text-[64px] leading-[68px] tracking-tight">{`+${count}`}</Text>
                    <Text className="text-muted font-sans text-[24px] leading-[30px]">
                        {count === 1 ? t("referrals.landed.month") : t("referrals.landed.months")}
                    </Text>
                </View>
                <Text className="text-muted text-subtitle pt-1">{who}</Text>
            </View>
            <View className="border-foreground mt-5 border-t">
                <Line
                    label={banked ? t("referrals.landed.starts") : t("referrals.landed.until")}
                    value={
                        banked || until === null
                            ? t("referrals.landed.after")
                            : formatSentenceDate(new Date(until), language)
                    }
                />
                <Line label={t("referrals.landed.renews")} value={t("common.never")} />
                <Line
                    label={t("referrals.landed.fromFriends")}
                    value={t("referrals.landed.ofCap", {
                        cap: REFERRAL_YEARLY_CAP,
                        count: earnedThisYear(overview.friends, now),
                    })}
                />
            </View>
            <Button className="mt-6 rounded-full" fullWidth onPress={onDismiss} variant="primary">
                {t("common.done")}
            </Button>
            <Button
                className="mt-2 rounded-full"
                fullWidth
                onPress={() => {
                    onDismiss();
                    onInvite();
                }}
                variant="ghost"
            >
                {t("referrals.landed.another")}
            </Button>
        </PromptSheet>
    );
}

function Line({ label, value }: { label: string; value: string }) {
    return (
        <View className="border-border flex-row items-center justify-between border-b py-3">
            <Text className="text-foreground text-body">{label}</Text>
            <Text className="text-foreground text-subtitle font-mono">{value}</Text>
        </View>
    );
}
